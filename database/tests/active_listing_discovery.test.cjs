// Run only against an explicitly selected disposable database with migration 189.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { readFileSync } = require('node:fs');
const path = require('node:path');
const { Pool } = require('pg');
const { graphql, parse, validate } = require('graphql');
const { createPostGraphileSchema } = require('postgraphile');

const databaseUrl = process.env.TEST_DATABASE_URL;
test('active discovery filters before pagination while preserving details and rewards', { skip: !databaseUrl, timeout: 60000 }, async () => {
  const pool = new Pool({ connectionString: databaseUrl });
  const client = await pool.connect();
  try {
    const schema = await createPostGraphileSchema(client, ['app_public'], {
      ignoreRBAC: false, ignoreIndexes: false, dynamicJson: true, setofFunctionsContainNulls: false
    });
    const root = path.resolve(__dirname, '../..');
    for (const [file, pattern] of [
      ['frontend/src/pages/accounts/[accountId].tsx', /const PUBLIC_ACCOUNT_DETAIL_SSR_QUERY = \/\* GraphQL \*\/ `([\s\S]*?)`;/],
      ['mobile-app/src/services/graphql/profile.ts', /const PUBLIC_PROFILE_WITH_STATE_QUERY = gql`([\s\S]*?)`;/],
      ['frontend/src/pages/campaigns/[campaignId]/index.tsx', /const MY_ACTIVE_NEEDS_FOR_CAMPAIGN_QUERY = gql`([\s\S]*?)`;/],
      ['frontend/src/pages/campaigns/[campaignId]/index.tsx', /const MY_ACTIVE_RESOURCES_FOR_CAMPAIGN_QUERY = gql`([\s\S]*?)`;/]
    ]) {
      const source = readFileSync(path.join(root, file), 'utf8').match(pattern)?.[1];
      assert.ok(source, `missing query in ${file}`);
      assert.deepEqual(validate(schema, parse(source)).map(e => e.message), [], file);
    }
    await client.query('begin');
    const owner = randomUUID(), unverified = randomUUID();
    await client.query(`insert into app_public.account(id, external_subject, display_name, avatar_url, activation_verified_at)
      values ($1,$2,'Discovery owner','https://example.com/avatar.png',now()),
             ($3,$4,'Unverified','https://example.com/avatar.png',null)`,
      [owner, `discovery-${owner}`, unverified, `discovery-${unverified}`]);
    // Higher IDs are expired: client-side filtering after first:5 would return no live needs.
    const ids = Array.from({ length: 12 }, (_, i) => `f9870000-0000-4000-8000-${String(i + 1).padStart(12, '0')}`);
    for (let i = 0; i < ids.length; i++) {
      await client.query(`insert into app_public.need(id,creator_account_id,title,intensity,is_active,expires_at,image_urls,created_at)
        values($1,$2,$3,'sharing',true,case when $4 then now()-interval '1 hour' else null end,
          array['https://example.com/image.png'],now()-interval '3 days')`,
      [ids[i], owner, `Discovery need ${i}`, i >= 6]);
    }
    const hiddenNeed = randomUUID();
    await client.query(`insert into app_public.need(id,creator_account_id,title,intensity,is_active)
      values($1,$2,'Private unverified','sharing',true)`, [hiddenNeed, unverified]);
    const liveResource = randomUUID(), expiredResource = randomUUID();
    await client.query(`insert into app_public.resource(id,creator_account_id,title,intensity,is_active,expires_at,image_urls)
      values($1,$3,'Live resource','sharing',true,null,array['https://example.com/image.png']),
            ($2,$3,'Expired resource','sharing',true,now()-interval '1 hour',array['https://example.com/image.png'])`,
    [liveResource, expiredResource, owner]);
    const run = async (source, variableValues) => {
      const result = await graphql({ schema, source, variableValues, contextValue: { pgClient: client } });
      assert.equal(result.errors?.map(e => e.message).join('; '), undefined);
      return result.data;
    };
    await client.query('set local role anonymous');
    await client.query("select set_config('jwt.claims.role','anonymous',true),set_config('jwt.claims.account_id','',true)");
    const source = `query($owner: UUID!, $expired: UUID!, $private: UUID!) {
      needs: activeProfileNeeds(pAccountId:$owner,first:5) { nodes { id } pageInfo { hasNextPage endCursor } }
      resources: activeProfileResources(pAccountId:$owner,first:5) { nodes { id } }
      hidden: activeProfileNeeds(pAccountId:$private) { nodes { id } }
      detail: needById(id:$expired) { id isActive }
      state: publicListingState(pKind:"need",pId:$expired)
    }`;
    const result = await run(source, { owner, expired: ids[11], private: unverified });
    assert.deepEqual(result.needs.nodes.map(n => n.id), ids.slice(1, 6).reverse());
    assert.equal(result.needs.pageInfo.hasNextPage, true);
    assert.deepEqual(result.resources.nodes.map(n => n.id), [liveResource]);
    assert.equal(result.hidden.nodes.length, 0);
    assert.equal(result.detail.id, ids[11]);
    assert.equal(result.state, 'ACTIVE');
    const next = await run(`query($owner:UUID!,$after:Cursor){ activeProfileNeeds(pAccountId:$owner,first:5,after:$after){ nodes{id} } }`,
      { owner, after: result.needs.pageInfo.endCursor });
    assert.deepEqual(next.activeProfileNeeds.nodes.map(n => n.id), [ids[0]]);
    await client.query('reset role');
    await client.query('set local role identified_account');
    await client.query("select set_config('jwt.claims.role','identified_account',true),set_config('jwt.claims.account_id',$1,true)", [owner]);
    const ownerData = await run(`query($owner:UUID!,$expired:UUID!){ allNeeds(condition:{creatorAccountId:$owner}){nodes{id}} needById(id:$expired){id} }`,
      { owner, expired: ids[11] });
    assert.ok(ownerData.allNeeds.nodes.some(n => n.id === ids[11]));
    assert.equal(ownerData.needById.id, ids[11]);
    await client.query('reset role');
    const landing = await client.query('select id from app_public.latest_landing_items(50) where id = any($1::uuid[])', [[...ids, liveResource, expiredResource]]);
    const landingIds = landing.rows.map(row => row.id);
    assert.ok(landingIds.includes(ids[0]));
    assert.ok(landingIds.includes(liveResource));
    assert.ok(!landingIds.includes(ids[11]));
    assert.ok(!landingIds.includes(expiredResource));
    const eligible = await client.query('select id from app_public.latest_landing_accounts(50) where id=$1', [owner]);
    assert.equal(eligible.rowCount, 1);
    // An account whose only active listings have expired is not eligible.
    await client.query('update app_public.need set expires_at=now()-interval \'1 hour\' where creator_account_id=$1', [owner]);
    await client.query('update app_public.resource set expires_at=now()-interval \'1 hour\' where creator_account_id=$1', [owner]);
    const accounts = await client.query('select id from app_public.latest_landing_accounts(50) where id=$1', [owner]);
    assert.equal(accounts.rowCount, 0);
    // Make the fixtures pre-cutover and distinguish expired versus null-expiry legacy needs.
    await client.query("insert into app_private.listing_reward_policy(singleton,effective_at) values(true,now()-interval '1 day') on conflict(singleton) do update set effective_at=excluded.effective_at");
    await client.query('update app_public.need set expires_at=null where id=$1', [ids[0]]);
    await client.query('select * from app_private.issue_delayed_token_rewards(now())');
    const rewards = await client.query("select idempotency_key from app_public.token_movement where idempotency_key=any($1::text[])",
      [[`need:${ids[0]}:age_24h_reward`, `need:${ids[11]}:age_24h_reward`]]);
    assert.deepEqual(rewards.rows.map(r => r.idempotency_key), [`need:${ids[0]}:age_24h_reward`]);
    await client.query('rollback');
  } finally {
    client.release();
    await pool.end();
  }
});