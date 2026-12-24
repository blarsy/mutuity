// Run with TEST_DATABASE_URL pointing to a disposable migrated database whose
// name ends in _session_race: node --test database/tests/session_deletion_race.test.cjs
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { Client } = require('pg');

const url = process.env.TEST_DATABASE_URL;
if (!url || !new URL(url).pathname.endsWith('_session_race')) {
  throw new Error('TEST_DATABASE_URL must name a disposable database ending in _session_race');
}

const issue = (client, id, hash) => client.query(
  `select app_private.create_account_session($1, 'admin', $2, now() + interval '1 day') as id`,
  [id, hash]
);
const find = (client, hash) => client.query('select * from app_private.find_account_session($1)', [hash]);
const removeAccount = async (client, id) => {
  await client.query("select set_config('jwt.claims.account_id', $1, true)", [id]);
  return client.query('select app_public.delete_my_account()');
};
const outcome = promise => promise.then(value => ({ value }), error => ({ error }));

async function waitForBlock(observer, waiter, blocker) {
  const deadline = Date.now() + 5000;
  while (Date.now() < deadline) {
    const result = await observer.query('select $1::int = any(pg_blocking_pids($2::int)) as blocked',
      [blocker.processID, waiter.processID]);
    if (result.rows[0].blocked) return;
    await new Promise(resolve => setTimeout(resolve, 20));
  }
  throw new Error('Expected transaction did not block on the other session');
}

test('session issuance and account deletion serialize in both orders', async t => {
  const clients = Array.from({ length: 3 }, () => new Client({ connectionString: url }));
  const [observer, first, second] = clients;
  const accounts = [];
  try {
    for (const client of clients) {
      await client.connect();
      await client.query("set statement_timeout = '10s'");
    }
    async function account(subject = `session-race-${randomUUID()}`, role = 'identified_account') {
      const id = randomUUID();
      await observer.query(`insert into app_public.account
        (id, external_subject, display_name, role_name, activation_verified_at)
        values ($1, $2, 'Race fixture', $3, now())`, [id, subject, role]);
      accounts.push(id);
      return id;
    }
    async function beginBoth() {
      await first.query('begin');
      await second.query('begin');
    }
    async function rollbackBoth() {
      await first.query('rollback');
      await second.query('rollback');
    }

    await t.test('deletion commits first: waiting issuance rechecks and rejects', async () => {
      const id = await account();
      const hash = randomUUID();
      await beginBoth();
      try {
        await removeAccount(first, id);
        const pending = outcome(issue(second, id, hash));
        await waitForBlock(observer, second, first);
        await first.query('commit');
        const result = await pending;
        assert.match(result.error?.message ?? '', /Account is unavailable/);
        await second.query('rollback');
        assert.equal((await find(observer, hash)).rowCount, 0);
        assert.equal((await observer.query('select count(*)::int as n from app_private.account_session where account_id = $1', [id])).rows[0].n, 0);
      } finally { await rollbackBoth(); }
    });

    await t.test('deletion rolls back: waiting issuance succeeds with current account role', async () => {
      const id = await account();
      const hash = randomUUID();
      await beginBoth();
      try {
        await removeAccount(first, id);
        const pending = outcome(issue(second, id, hash));
        await waitForBlock(observer, second, first);
        await first.query('rollback');
        const result = await pending;
        assert.ifError(result.error);
        assert.ok(result.value.rows[0].id);
        const session = await find(second, hash);
        assert.equal(session.rows[0].role_name, 'identified_account');
        assert.ok(session.rows[0].email_verified_at);
        await second.query('rollback');
        assert.equal((await find(observer, hash)).rowCount, 0);
        assert.equal((await observer.query('select external_subject from app_public.account where id = $1', [id])).rows[0].external_subject.startsWith('deleted-'), false);
      } finally { await rollbackBoth(); }
    });

    await t.test('issuance commits first: waiting deletion revokes the new session', async () => {
      const id = await account();
      const hash = randomUUID();
      await beginBoth();
      try {
        assert.ok((await issue(first, id, hash)).rows[0].id);
        const pending = outcome(removeAccount(second, id));
        await waitForBlock(observer, second, first);
        await first.query('commit');
        const result = await pending;
        assert.ifError(result.error);
        assert.equal((await find(second, hash)).rowCount, 0);
        assert.ok((await second.query('select revoked_at from app_private.account_session where session_token_hash = $1', [hash])).rows[0].revoked_at);
        await second.query('rollback');
        assert.equal((await find(observer, hash)).rowCount, 1, 'rollback restores session and account');
        await second.query('begin');
        await removeAccount(second, id);
        await second.query('commit');
        assert.equal((await find(observer, hash)).rowCount, 0);
        assert.ok((await observer.query('select revoked_at from app_private.account_session where session_token_hash = $1', [hash])).rows[0].revoked_at);
      } finally { await rollbackBoth(); }
    });

    await t.test('issuance rolls back: deletion proceeds without a session', async () => {
      const id = await account();
      const hash = randomUUID();
      await beginBoth();
      try {
        await issue(first, id, hash);
        const pending = outcome(removeAccount(second, id));
        await waitForBlock(observer, second, first);
        await first.query('rollback');
        const result = await pending;
        assert.ifError(result.error);
        await second.query('commit');
        assert.equal((await find(observer, hash)).rowCount, 0);
        assert.equal((await observer.query('select count(*)::int as n from app_private.account_session where account_id = $1', [id])).rows[0].n, 0);
      } finally { await rollbackBoth(); }
    });

    await t.test('legacy unrevoked sessions on deleted accounts are never accepted', async () => {
      const id = await account(`deleted-${randomUUID()}`);
      const hash = randomUUID();
      await observer.query(`insert into app_private.account_session (account_id, role_name, session_token_hash, expires_at)
        values ($1, 'identified_account', $2, now() + interval '1 day')`, [id, hash]);
      assert.equal((await find(observer, hash)).rowCount, 0);
      await assert.rejects(issue(observer, id, randomUUID()), /Account is unavailable/);
      assert.equal((await issue(observer, randomUUID(), randomUUID())).rows[0].id, null);
    });

    await t.test('active, revoked and expired sessions retain existing lookup behavior', async () => {
      const id = await account(`session-race-admin-${randomUUID()}`, 'admin');
      const active = randomUUID();
      const revoked = randomUUID();
      const expired = randomUUID();
      await observer.query('begin');
      try {
        // The account role, not the caller-supplied role, is authoritative.
        await observer.query(`select app_private.create_account_session($1, 'identified_account', $2, now() + interval '1 day')`, [id, active]);
        await issue(observer, id, revoked);
        await observer.query('select app_private.revoke_account_session($1)', [revoked]);
        await observer.query(`select app_private.create_account_session($1, 'identified_account', $2, now() - interval '1 day')`, [id, expired]);
        const session = await find(observer, active);
        assert.equal(session.rowCount, 1);
        assert.equal(session.rows[0].role_name, 'admin');
        assert.ok(session.rows[0].email_verified_at);
        assert.equal((await find(observer, revoked)).rowCount, 0);
        assert.equal((await find(observer, expired)).rowCount, 0);
      } finally { await observer.query('rollback'); }
      assert.equal((await find(observer, active)).rowCount, 0);
    });
  } finally {
    for (const client of [first, second]) {
      if (client?._connected && !client._ending) await client.query('rollback').catch(() => {});
    }
    if (observer?._connected && !observer._ending && accounts.length) {
      await observer.query('delete from app_public.operational_log where account_id = any($1::uuid[])', [accounts]);
      await observer.query('delete from app_private.account_session where account_id = any($1::uuid[])', [accounts]);
      await observer.query('delete from app_public.account where id = any($1::uuid[])', [accounts]);
    }
    for (const client of clients) await client.end().catch(() => {});
  }
});