import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import path from "node:path";
import { Client } from "pg";

jest.setTimeout(60000);
const database = path.resolve(__dirname, "../../../database/migrations");
const ddl = (file: string) => readFileSync(path.join(database, file), "utf8")
  .replace(/^begin;\s*/i, "").replace(/\s*commit;\s*$/i, "");
const migration = ddl("186_exclude_unlocated_search.sql");
const migration185 = ddl("185_campaign_search_filter.sql");
// Requires a disposable superuser database: the test performs transactional DDL and CREATE ROLE.
const describeDatabase = process.env.TEST_DATABASE_URL ? describe : describe.skip;
const filter = "app_public.tri_state_filter";
const oldNeed = `app_public.search_needs(numeric,numeric,numeric,numeric,text,${filter},${filter},${filter},${filter},integer,boolean,numeric,app_public.need_intensity[],uuid[])`;
const oldResource = `app_public.search_resources(numeric,numeric,numeric,numeric,text,integer[],${filter},${filter},${filter},${filter},${filter},${filter},integer,boolean,numeric,uuid[])`;
const newNeed = oldNeed.replace(/\)$/, ",boolean)");
const newResource = oldResource.replace(/\)$/, ",boolean)");
const quote = (name: string) => `"${name.replace(/"/g, '""')}"`;

describeDatabase("migration 186 privilege preservation", () => {
  let client: Client;
  let delegate: string;
  let recipient: string;
  let defaultRole: string;

  async function acl(signature: string) {
    return (await client.query(`select pg_get_userbyid(p.proowner) as owner,
      case when a.grantee=0 then 'PUBLIC' else pg_get_userbyid(a.grantee) end as grantee,
      pg_get_userbyid(a.grantor) as grantor,a.privilege_type,a.is_grantable
      from pg_proc p, lateral aclexplode(coalesce(p.proacl,acldefault('f',p.proowner))) a
      where p.oid=$1::regprocedure order by grantee,grantor,a.privilege_type,a.is_grantable`, [signature])).rows;
  }

  beforeEach(async () => {
    client = new Client({ connectionString: process.env.TEST_DATABASE_URL });
    await client.connect();
    await client.query("begin");
    const suffix = randomUUID().replace(/-/g, "");
    delegate = `delegate ${suffix}`;
    recipient = `recipient "${suffix}`;
    defaultRole = `default_${suffix}`;
    for (const role of [delegate, recipient, defaultRole]) await client.query(`create role ${quote(role)} nologin`);
    await client.query(`alter default privileges in schema app_public grant execute on functions to ${quote(defaultRole)};
      grant usage on schema app_public to ${quote(delegate)}`);
  });

  afterEach(async () => {
    try { await client.query("rollback"); } finally { await client.end(); }
  });

  it("preserves exact prior ACLs, delegated grantors and grant options across upgrade and rerun", async () => {
    // Migration 185 restores the prior signatures, including on fresh installs.
    await client.query(migration185);
    for (const signature of [oldNeed, oldResource]) {
      await client.query(`revoke all on function ${signature} from public, anonymous, identified_account, admin, ${quote(defaultRole)} cascade;
        grant execute on function ${signature} to ${quote(delegate)} with grant option;
        set local role ${quote(delegate)};
        grant execute on function ${signature} to ${quote(recipient)} granted by ${quote(delegate)};
        reset role`);
    }
    await client.query(`grant execute on function ${oldNeed} to identified_account;
      grant execute on function ${oldResource} to anonymous with grant option;
      revoke usage on schema app_public from ${quote(delegate)}`);
    const need = await acl(oldNeed);
    const resource = await acl(oldResource);
    expect(need).toEqual(expect.arrayContaining([
      expect.objectContaining({ grantee: delegate, is_grantable: true }),
      expect.objectContaining({ grantee: recipient, grantor: delegate, is_grantable: false })
    ]));
    for (let pass = 0; pass < 2; pass++) {
      await client.query(migration);
      expect(await acl(newNeed)).toEqual(need);
      expect(await acl(newResource)).toEqual(resource);
      expect((await client.query("select to_regprocedure($1) as need,to_regprocedure($2) as resource", [oldNeed, oldResource])).rows[0]).toEqual({ need: null, resource: null });
      expect((await client.query("select has_schema_privilege($1,'app_public','usage') as allowed", [delegate])).rows[0].allowed).toBe(false);
    }
  });

  it("retains current ACLs on rerun, rejects unknown overloads and rolls back safely", async () => {
    await client.query(migration);
    const need = await acl(newNeed);
    const resource = await acl(newResource);
    await client.query("create function app_public.search_needs(integer) returns integer language sql as 'select $1'");
    await client.query("savepoint before_migration");
    await expect(client.query(migration)).rejects.toThrow("Unexpected search function overload");
    await client.query("rollback to savepoint before_migration");
    expect(await acl(newNeed)).toEqual(need);
    expect(await acl(newResource)).toEqual(resource);
  });

  it("preserves a non-default function owner and its ACL", async () => {
    await client.query(migration185);
    await client.query(`alter function ${oldNeed} owner to ${quote(delegate)};
      alter function ${oldResource} owner to ${quote(delegate)};
      revoke all on function ${oldNeed}, ${oldResource} from public, anonymous, identified_account, admin cascade;
      grant execute on function ${oldNeed}, ${oldResource} to ${quote(recipient)} with grant option`);
    const need = await acl(oldNeed);
    const resource = await acl(oldResource);
    expect(need[0].owner).toBe(delegate);
    await client.query(migration);
    expect(await acl(newNeed)).toEqual(need);
    expect(await acl(newResource)).toEqual(resource);
  });

  it("retains newer canonical ACLs when historical migration 185 loads before 186", async () => {
    await client.query(migration);
    await client.query(`revoke all on function ${newNeed}, ${newResource} from public,anonymous,identified_account,admin,${quote(defaultRole)} cascade;
      grant execute on function ${newNeed}, ${newResource} to ${quote(delegate)} with grant option;
      set local role ${quote(delegate)};
      grant execute on function ${newNeed}, ${newResource} to ${quote(recipient)} granted by ${quote(delegate)};
      reset role;
      revoke usage on schema app_public from ${quote(delegate)}`);
    const need = await acl(newNeed);
    const resource = await acl(newResource);
    await client.query(migration185);
    expect(await acl(oldNeed)).toEqual(need);
    expect(await acl(oldResource)).toEqual(resource);
    await client.query(migration);
    expect(await acl(newNeed)).toEqual(need);
    expect(await acl(newResource)).toEqual(resource);
  });

  it("prefers current ACLs over an old overload and keeps canonical defaults when neither exists", async () => {
    await client.query(migration);
    await client.query(`revoke all on function ${newNeed} from public,anonymous,admin,${quote(defaultRole)};
      revoke all on function ${newResource} from public,identified_account,admin,${quote(defaultRole)};
      grant execute on function ${newNeed} to ${quote(delegate)} with grant option;
      grant execute on function ${newResource} to ${quote(recipient)};
      create function ${oldNeed} returns setof app_public.search_need_result language sql as 'select null::app_public.search_need_result where false';
      create function ${oldResource} returns setof integer language sql as 'select null::integer where false'`);
    const need = await acl(newNeed);
    const resource = await acl(newResource);
    await client.query(migration);
    expect(await acl(newNeed)).toEqual(need);
    expect(await acl(newResource)).toEqual(resource);
    await client.query(`drop function ${newNeed}; drop function ${newResource}`);
    await client.query(migration);
    const freshNeed = await acl(newNeed);
    const freshResource = await acl(newResource);
    for (const rows of [freshNeed, freshResource]) {
      for (const grantee of ["anonymous", "identified_account", "admin", defaultRole]) {
        expect(rows).toEqual(expect.arrayContaining([expect.objectContaining({ grantee })]));
      }
    }
    expect(freshNeed.some(row => row.grantee === "PUBLIC")).toBe(false);
    expect(freshResource.some(row => row.grantee === "PUBLIC")).toBe(true);
  });
});