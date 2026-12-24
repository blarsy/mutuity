import { randomUUID } from "node:crypto";
import { graphql, type GraphQLSchema } from "graphql";
import { Pool, type PoolClient } from "pg";
import { createPostGraphileSchema } from "postgraphile";

// Requires a disposable owner database migrated through at least 191.
const databaseUrl = process.env.TEST_DATABASE_URL;
const describeDatabase = databaseUrl && process.env.TEST_LIFECYCLE_DISPOSABLE === "1" ? describe : describe.skip;
jest.setTimeout(60000);

const query = `query Boundary($owner: UUID!, $need: UUID!, $resource: UUID!, $campaign: UUID!, $term: String!) {
  needById(id: $need) { id title description imageUrls }
  resourceById(id: $resource) { id title description imageUrls }
  activeProfileNeeds(pAccountId: $owner) { nodes { id title description imageUrls } }
  activeProfileResources(pAccountId: $owner) { nodes { id title description imageUrls } }
  searchNeeds(searchText: $term) { nodes { id title description imageUrls } }
  searchResources(searchText: $term) { nodes { id title description imageUrls } }
  sentResourceBids(activeOnly: false) { nodes { id resourceByResourceId { id title description imageUrls } } }
  receivedResourceBids(activeOnly: false) { nodes { id resourceByResourceId { id title description imageUrls } } }
  allNeedClaims(condition: {needId: $need}) { nodes { id needByNeedId { id title description imageUrls } } }
  allCampaignNeeds(condition: {campaignId: $campaign}) { nodes { needId needByNeedId { id title description imageUrls } } }
  allCampaignResources(condition: {campaignId: $campaign}) { nodes { resourceId resourceByResourceId { id title description imageUrls } } }
  listChatConversations(pSearch: $term) { nodes { contextId contextTitle contextImageUrl } }
}`;

describeDatabase("deleted listing GraphQL and definer boundaries", () => {
  let pool: Pool, client: PoolClient, schema: GraphQLSchema;
  let owner: string, participant: string, campaignOwner: string, admin: string;
  let need: string, resource: string, campaign: string, claim: string, bid: string;
  const term = `Boundary${randomUUID().replace(/-/g, "")}`;
  const image = "https://example.test/private-boundary.png";
  const insertId = async (sql: string, args: unknown[] = []) => (await client.query(sql, args)).rows[0].id as string;

  async function identity(role: "anonymous" | "identified_account" | "admin", account = "") {
    await client.query("reset role");
    await client.query(`set local role ${role}`);
    await client.query("select set_config('jwt.claims.role',$1,true),set_config('jwt.claims.account_id',$2,true)", [role, account]);
  }
  async function execute() {
    const result = await graphql({ schema, source: query, variableValues: { owner, need, resource, campaign, term }, contextValue: { pgClient: client } });
    expect(result.errors?.map(error => error.message)).toBeUndefined();
    return result.data as Record<string, any>;
  }
  async function run(source: string, variableValues: Record<string, unknown> = {}) {
    const result = await graphql({ schema, source, variableValues, contextValue: { pgClient: client } });
    expect(result.errors?.map(error => error.message)).toBeUndefined();
    return result.data as Record<string, any>;
  }

  beforeAll(async () => {
    pool = new Pool({ connectionString: databaseUrl });
    client = await pool.connect();
    schema = await createPostGraphileSchema(client, ["app_public"], {
      ignoreRBAC: false, ignoreIndexes: false, dynamicJson: true, setofFunctionsContainNulls: false
    });
  });
  afterAll(async () => { client?.release(); await pool?.end(); });
  beforeEach(async () => {
    await client.query("begin");
    const accounts: string[] = [];
    for (const role of ["identified_account", "identified_account", "identified_account", "admin"]) {
      accounts.push(await insertId(`insert into app_public.account(external_subject,display_name,activation_verified_at,role_name)
        values ($1,'Boundary account',now(),$2) returning id`, [`boundary-${randomUUID()}@example.com`, role]));
    }
    [owner, participant, campaignOwner, admin] = accounts;
    need = await insertId(`insert into app_public.need(creator_account_id,title,description,image_urls,intensity)
      values ($1,$2,'Need secret',array[$3],'sharing') returning id`, [owner, `${term} need`, image]);
    resource = await insertId(`insert into app_public.resource(creator_account_id,title,description,image_urls,intensity)
      values ($1,$2,'Resource secret',array[$3],'sharing') returning id`, [owner, `${term} resource`, image]);
    campaign = await insertId(`insert into app_public.campaign(creator_account_id,title,theme,rewards_multiplier,airdrop_amount,start_at,airdrop_at,end_at,moderation_status)
      values ($1,'Boundary campaign','test',5,3000,now()-interval '1 day',now(),now()+interval '1 day','approved') returning id`, [campaignOwner]);
    await client.query("insert into app_public.campaign_need(campaign_id,need_id,status,is_current) values($1,$2,'accepted',true)", [campaign, need]);
    await client.query("insert into app_public.campaign_resource(campaign_id,resource_id,status,is_current) values($1,$2,'accepted',true)", [campaign, resource]);
    claim = await insertId("insert into app_public.need_claim(need_id,claimer_account_id,status) values($1,$2,'withdrawn') returning id", [need, participant]);
    bid = await insertId("insert into app_public.resource_bid(resource_id,bidder_account_id,status) values($1,$2,'withdrawn') returning id", [resource, participant]);
    await client.query("insert into app_public.claim_conversation(need_id,creator_account_id,claimer_account_id,need_claim_id) values($1,$2,$3,$4)", [need, owner, participant, claim]);
    await client.query("insert into app_public.resource_conversation(resource_id,owner_account_id,bidder_account_id) values($1,$2,$3)", [resource, owner, participant]);
  });
  afterEach(async () => { await client.query("rollback"); });

  it("keeps history while enforcing listing RLS on definer results and campaign relations", async () => {
    await identity("identified_account", participant);
    const active = await execute();
    expect(active.needById).toMatchObject({ title: `${term} need`, description: "Need secret", imageUrls: [image] });
    expect(active.resourceById).toMatchObject({ title: `${term} resource`, description: "Resource secret", imageUrls: [image] });
    expect(active.sentResourceBids.nodes).toContainEqual({ id: bid, resourceByResourceId: expect.objectContaining({ id: resource, title: `${term} resource` }) });
    expect(active.allNeedClaims.nodes).toContainEqual({ id: claim, needByNeedId: expect.objectContaining({ id: need }) });
    expect(active.searchNeeds.nodes.map((row: any) => row.id)).toContain(need);
    expect(active.searchResources.nodes.map((row: any) => row.id)).toContain(resource);
    expect(active.listChatConversations.nodes.map((row: any) => row.contextId)).toEqual(expect.arrayContaining([need, resource]));
    const activeLinks = await run(`query {
      publicCampaignNeedLinks { nodes { campaignId needId } }
      publicCampaignResourceLinks { nodes { campaignId resourceId } }
    }`);
    expect(activeLinks.publicCampaignNeedLinks.nodes).toContainEqual({ campaignId: campaign, needId: need });
    expect(activeLinks.publicCampaignResourceLinks.nodes).toContainEqual({ campaignId: campaign, resourceId: resource });

    await client.query("reset role");
    await client.query("update app_public.need set is_active=false where id=$1", [need]);
    await client.query("update app_public.resource set is_active=false where id=$1", [resource]);
    await identity("identified_account", participant);
    const deleted = await execute();
    expect(deleted.needById).toBeNull();
    expect(deleted.resourceById).toBeNull();
    expect(deleted.activeProfileNeeds.nodes).toEqual([]);
    expect(deleted.activeProfileResources.nodes).toEqual([]);
    expect(deleted.searchNeeds.nodes).toEqual([]);
    expect(deleted.searchResources.nodes).toEqual([]);
    expect(deleted.sentResourceBids.nodes).toContainEqual({ id: bid, resourceByResourceId: null });
    expect(deleted.allNeedClaims.nodes).toContainEqual({ id: claim, needByNeedId: null });
    expect(deleted.listChatConversations.nodes).toEqual([]);
    const historyMutations = await run(`mutation($claim:UUID!,$bid:UUID!) {
      cancelNeedClaim(input:{needClaimId:$claim}) { needClaim { id needByNeedId { title description imageUrls } } }
      cancelResourceBid(input:{resourceBidId:$bid}) { resourceBid { id resourceByResourceId { title description imageUrls } } }
    }`, { claim, bid });
    expect(historyMutations.cancelNeedClaim.needClaim).toEqual({ id: claim, needByNeedId: null });
    expect(historyMutations.cancelResourceBid.resourceBid).toEqual({ id: bid, resourceByResourceId: null });
    expect((await client.query("select id,title,description,image_urls from app_public.need where id=$1", [need])).rows).toEqual([]);
    expect((await client.query("select id,title,description,image_urls from app_public.resource where id=$1", [resource])).rows).toEqual([]);
    // Negative control: definer chat does bypass RLS if its visibility guard is removed.
    // The DDL is confined to this transaction and rolled back before continuing.
    await client.query("reset role");
    await client.query("savepoint chat_negative_control");
    await client.query(`create or replace function app_private.chat_listing_visible(
      p_kind app_public.chat_context_kind, p_id uuid, p_viewer uuid
    ) returns boolean language sql stable security definer
      set search_path = pg_catalog, app_public, app_private as $$ select true $$`);
    await identity("identified_account", participant);
    const unsafe = await run(`query($term:String!) { listChatConversations(pSearch:$term) { nodes { contextId contextTitle contextImageUrl } } }`, { term });
    expect(unsafe.listChatConversations.nodes).toEqual(expect.arrayContaining([
      { contextId: need, contextTitle: `${term} need`, contextImageUrl: image },
      { contextId: resource, contextTitle: `${term} resource`, contextImageUrl: image }
    ]));
    await client.query("reset role");
    await client.query("rollback to savepoint chat_negative_control");
    await identity("identified_account", campaignOwner);
    const campaignView = await execute();
    expect(campaignView.allCampaignNeeds.nodes).toContainEqual({ needId: need, needByNeedId: null });
    expect(campaignView.allCampaignResources.nodes).toContainEqual({ resourceId: resource, resourceByResourceId: null });
    await identity("identified_account", owner);
    const ownerView = await execute();
    expect(ownerView.needById).toMatchObject({ id: need, title: `${term} need` });
    expect(ownerView.resourceById).toMatchObject({ id: resource, title: `${term} resource` });
    expect(ownerView.receivedResourceBids.nodes).toContainEqual({ id: bid, resourceByResourceId: expect.objectContaining({ id: resource }) });
    await identity("admin", admin);
    const adminView = await execute();
    expect(adminView.needById).toMatchObject({ id: need, title: `${term} need` });
    expect(adminView.resourceById).toMatchObject({ id: resource, title: `${term} resource` });
    const adminLists = await run(`query($term:String!) {
      adminListNeeds(pSearch:$term) { nodes { id title } }
      adminListResources(pSearch:$term) { nodes { id title } }
      adminListClaims(pSearch:$term) { nodes { id needTitle } }
    }`, { term });
    expect(adminLists.adminListNeeds.nodes).toContainEqual({ id: need, title: `${term} need` });
    expect(adminLists.adminListResources.nodes).toContainEqual({ id: resource, title: `${term} resource` });
    expect(adminLists.adminListClaims.nodes).toContainEqual({ id: claim, needTitle: `${term} need` });

    await identity("anonymous");
    const publicView = await run(`query($need:UUID!,$resource:UUID!,$term:String!) {
      needById(id:$need) { title description imageUrls }
      resourceById(id:$resource) { title description imageUrls }
      searchNeeds(searchText:$term) { nodes { id title imageUrls } }
      searchResources(searchText:$term) { nodes { id title imageUrls } }
      publicCampaignNeedLinks { nodes { campaignId needId } }
      publicCampaignResourceLinks { nodes { campaignId resourceId } }
    }`, { need, resource, campaign, term });
    expect(publicView.needById).toBeNull();
    expect(publicView.resourceById).toBeNull();
    expect(publicView.searchNeeds.nodes).toEqual([]);
    expect(publicView.searchResources.nodes).toEqual([]);
    expect(publicView.publicCampaignNeedLinks.nodes).not.toContainEqual({ campaignId: campaign, needId: need });
    expect(publicView.publicCampaignResourceLinks.nodes).not.toContainEqual({ campaignId: campaign, resourceId: resource });
  });

  it("does not leak nested listing data from campaign decision mutation payloads", async () => {
    await client.query("update app_public.campaign_need set status='pending' where campaign_id=$1 and need_id=$2", [campaign, need]);
    await client.query("update app_public.campaign_resource set status='pending' where campaign_id=$1 and resource_id=$2", [campaign, resource]);
    const needSubmission = (await client.query("select submission_id from app_public.campaign_need where campaign_id=$1 and need_id=$2", [campaign, need])).rows[0].submission_id;
    const resourceSubmission = (await client.query("select submission_id from app_public.campaign_resource where campaign_id=$1 and resource_id=$2", [campaign, resource])).rows[0].submission_id;
    await client.query("update app_public.need set is_active=false where id=$1", [need]);
    await client.query("update app_public.resource set is_active=false where id=$1", [resource]);
    await identity("identified_account", campaignOwner);
    const result = await run(`mutation($campaign:UUID!,$need:UUID!,$resource:UUID!,$ns:UUID!,$rs:UUID!) {
      acceptCampaignNeed(input:{campaignId:$campaign,needId:$need,expectedSubmissionId:$ns}) {
        campaignNeed { needId status needByNeedId { title description imageUrls } }
      }
      acceptCampaignResource(input:{campaignId:$campaign,resourceId:$resource,expectedSubmissionId:$rs}) {
        campaignResource { resourceId status resourceByResourceId { title description imageUrls } }
      }
    }`, { campaign, need, resource, ns: needSubmission, rs: resourceSubmission });
    expect(result.acceptCampaignNeed.campaignNeed).toEqual({ needId: need, status: "ACCEPTED", needByNeedId: null });
    expect(result.acceptCampaignResource.campaignResource).toEqual({ resourceId: resource, status: "ACCEPTED", resourceByResourceId: null });
  });
});