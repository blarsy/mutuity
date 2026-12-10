import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import path from "node:path";
import { Client } from "pg";

jest.setTimeout(60000);

const migration = readFileSync(path.resolve(__dirname, "../../../database/migrations/185_campaign_search_filter.sql"), "utf8")
  .replace(/^begin;\s*/i, "").replace(/\s*commit;\s*$/i, "");
// Transactional DDL and CREATE ROLE require an explicitly supplied disposable superuser database.
const describeDatabase = process.env.TEST_DATABASE_URL ? describe : describe.skip;
const filter = "app_public.tri_state_filter";
const needOld = `app_public.search_needs(numeric,numeric,numeric,numeric,text,${filter},${filter},${filter},${filter},integer,boolean,numeric,app_public.need_intensity[])`;
const needNew = needOld.replace(/\)$/, ",uuid[])");
const resourceOld = `app_public.search_resources(numeric,numeric,numeric,numeric,text,integer[],${filter},${filter},${filter},${filter},${filter},${filter},integer,boolean,numeric)`;
const resourceNew = resourceOld.replace(/\)$/, ",uuid[])");
const quote = (name: string) => `"${name.replace(/"/g, '""')}"`;

describeDatabase("migration 185 search function ACLs", () => {
  let client: Client;
  let delegate: string;
  let recipient: string;
  let defaultRole: string;

  async function acl(signature: string) {
    return (await client.query(`select pg_get_userbyid(p.proowner) as owner,
      case when a.grantee=0 then 'PUBLIC' else pg_get_userbyid(a.grantee) end as grantee,
      pg_get_userbyid(a.grantor) as grantor, a.privilege_type, a.is_grantable
      from pg_proc p, lateral aclexplode(coalesce(p.proacl,acldefault('f',p.proowner))) a
      where p.oid=$1::regprocedure order by grantee, grantor, a.privilege_type, a.is_grantable`, [signature])).rows;
  }

  async function dropSearches() {
    for (const signature of [needNew.replace(/\)$/, ",boolean)"), resourceNew.replace(/\)$/, ",boolean)"), needNew, resourceNew, needOld, resourceOld]) {
      await client.query(`drop function if exists ${signature}`);
    }
  }

  async function createOldSearches() {
    await client.query(`create function ${needOld} returns setof app_public.search_need_result
      language sql as 'select null::app_public.search_need_result where false';
      create function ${resourceOld} returns setof integer
      language sql as 'select null::integer where false'`);
  }

  beforeEach(async () => {
    client = new Client({ connectionString: process.env.TEST_DATABASE_URL });
    await client.connect();
    await client.query("begin");
    const suffix = randomUUID().replace(/-/g, "");
    delegate = `ACL delegate ${suffix}`;
    recipient = `ACL "recipient" ${suffix}`;
    defaultRole = `acl_default_${suffix}`;
    for (const role of [delegate, recipient, defaultRole]) await client.query(`create role ${quote(role)} nologin`);
    await client.query(`alter default privileges in schema app_public grant execute on functions to ${quote(defaultRole)}`);
    await client.query(`grant usage on schema app_public to ${quote(delegate)}`);
  });

  afterEach(async () => {
    try { await client.query("rollback"); } finally { await client.end(); }
  });

  it("preserves old-only ACLs, delegated grantors and grant options without default or canonical grant leakage; reruns safely", async () => {
    await dropSearches();
    await createOldSearches();
    for (const signature of [needOld, resourceOld]) {
      await client.query(`revoke all on function ${signature} from public, anonymous, identified_account, admin, ${quote(defaultRole)} cascade;
        grant execute on function ${signature} to ${quote(delegate)} with grant option;
        set local role ${quote(delegate)};
        grant execute on function ${signature} to ${quote(recipient)} granted by ${quote(delegate)};
        reset role`);
    }
    await client.query(`grant execute on function ${needOld} to identified_account;
      grant execute on function ${resourceOld} to anonymous with grant option;
      revoke usage on schema app_public from ${quote(delegate)}`);
    const expectedNeed = await acl(needOld);
    const expectedResource = await acl(resourceOld);
    expect(expectedNeed).toEqual(expect.arrayContaining([
      expect.objectContaining({ grantee: delegate, is_grantable: true }),
      expect.objectContaining({ grantee: recipient, grantor: delegate, is_grantable: false })
    ]));
    for (let pass = 0; pass < 2; pass++) {
      await client.query(migration);
      expect(await acl(needNew)).toEqual(expectedNeed);
      expect(await acl(resourceNew)).toEqual(expectedResource);
      expect((await client.query("select has_schema_privilege($1,'app_public','usage') as allowed", [delegate])).rows[0].allowed).toBe(false);
      expect((await client.query("select to_regprocedure($1) as need, to_regprocedure($2) as resource", [needOld, resourceOld])).rows[0])
        .toEqual({ need: null, resource: null });
    }
  });

  it("uses canonical and database default privileges only when no prior signature exists", async () => {
    await dropSearches();
    await client.query(migration);
    const need = await acl(needNew);
    const resource = await acl(resourceNew);
    for (const rows of [need, resource]) {
      for (const grantee of ["anonymous", "identified_account", "admin", defaultRole]) {
        expect(rows).toEqual(expect.arrayContaining([expect.objectContaining({ grantee, is_grantable: false })]));
      }
    }
    expect(need.some(row => row.grantee === "PUBLIC")).toBe(false);
    expect(resource).toEqual(expect.arrayContaining([expect.objectContaining({ grantee: "PUBLIC", is_grantable: false })]));
    await client.query(migration);
    expect(await acl(needNew)).toEqual(need);
    expect(await acl(resourceNew)).toEqual(resource);
  });

  it("prefers current signatures when both exist and rolls back a failed migration", async () => {
    await dropSearches();
    await client.query(migration);
    await client.query(`revoke all on function ${needNew} from public, anonymous, admin, ${quote(defaultRole)};
      revoke all on function ${resourceNew} from public, identified_account, admin, ${quote(defaultRole)};
      grant execute on function ${needNew} to ${quote(delegate)} with grant option;
      grant execute on function ${resourceNew} to ${quote(recipient)}`);
    const expectedNeed = await acl(needNew);
    const expectedResource = await acl(resourceNew);
    await createOldSearches();
    await client.query(`grant execute on function ${needOld}, ${resourceOld} to public, admin`);
    await client.query(migration);
    expect(await acl(needNew)).toEqual(expectedNeed);
    expect(await acl(resourceNew)).toEqual(expectedResource);

    // Unknown overloads abort after earlier DDL; rollback restores all signatures and ACLs.
    await createOldSearches();
    const oldNeed = await acl(needOld);
    await client.query("create function app_public.search_needs(integer) returns integer language sql as 'select $1'");
    await client.query("savepoint before_migration");
    await expect(client.query(migration)).rejects.toThrow("Unexpected search function overload");
    await client.query("rollback to savepoint before_migration");
    expect(await acl(needOld)).toEqual(oldNeed);
    expect(await acl(needNew)).toEqual(expectedNeed);
    expect(await acl(resourceNew)).toEqual(expectedResource);
    expect((await client.query("select to_regprocedure($1) is not null as present", [resourceOld])).rows[0].present).toBe(true);
  });
});