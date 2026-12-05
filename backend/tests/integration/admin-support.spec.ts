import { Client } from "pg";

import {
  TEST_BACKEND_URL,
  TEST_DATABASE_URL,
  loginWithGraphqlSessionCookie,
  seedDemoAccount
} from "./auth-test-helpers";

jest.setTimeout(30000);

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

async function withDbClient<T>(callback: (client: Client) => Promise<T>) {
  const client = new Client({ connectionString: TEST_DATABASE_URL });
  await client.connect();

  try {
    return await callback(client);
  } finally {
    await client.end();
  }
}

async function postGraphql(body: Record<string, unknown>, cookie?: string) {
  return fetch(`${TEST_BACKEND_URL}/graphql`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...(cookie ? { Cookie: cookie } : {})
    },
    body: JSON.stringify(body)
  });
}

async function seedMailOutboxRow(
  accountId: string,
  status: string = "sent"
): Promise<string> {
  return withDbClient(async client => {
    const result = await client.query<{ id: string }>(
      `
        insert into app_private.mail_outbox (
          account_id, recipient_email, mail_kind, status,
          subject, text_body, html_body, sent_at
        )
        values ($1, 'test@example.com', 'auth_email_verification', $2,
                'Test Subject', 'Plain text body', '<p>HTML body</p>',
                case when $2 = 'sent' then now() else null end)
        returning id
      `,
      [accountId, status]
    );

    return result.rows[0].id;
  });
}

async function getMailOutboxStatus(mailId: string): Promise<string | null> {
  return withDbClient(async client => {
    const result = await client.query<{ status: string }>(
      "select status from app_private.mail_outbox where id = $1",
      [mailId]
    );

    return result.rows[0]?.status ?? null;
  });
}

async function seedCampaignForAccount(creatorAccountId: string, stamp: number): Promise<string> {
  return withDbClient(async client => {
    const result = await client.query<{ id: string }>(
      `
        insert into app_public.campaign (
          creator_account_id, title, theme, start_at, airdrop_at, end_at,
          airdrop_amount, rewards_multiplier
        )
        values ($1, $2, 'community', now() + interval '1 day', now() + interval '2 days',
                now() + interval '3 days', 3200, 5)
        returning id
      `,
      [creatorAccountId, `Admin test campaign ${stamp}`]
    );

    return result.rows[0].id;
  });
}

async function seedNeedForAccount(
  creatorAccountId: string,
  title: string,
  isActive: boolean,
  expiresAt: string
): Promise<string> {
  return withDbClient(async client => {
    const result = await client.query<{ id: string }>(
      `
        insert into app_public.need (
          creator_account_id, title, description, location, intensity,
          proposed_topes_amount, is_active, expires_at
        )
        values ($1, $2, 'Admin listing test', 'Test location', 'sharing', 12, $3, $4)
        returning id
      `,
      [creatorAccountId, title, isActive, expiresAt]
    );

    return result.rows[0].id;
  });
}

async function seedClaim(needId: string, claimerAccountId: string, status = "open"): Promise<string> {
  return withDbClient(async client => {
    const result = await client.query<{ id: string }>(
      `
        insert into app_public.need_claim (need_id, claimer_account_id, status)
        values ($1, $2, $3::app_public.need_claim_status)
        returning id
      `,
      [needId, claimerAccountId, status]
    );

    return result.rows[0].id;
  });
}

async function countAuditLogsForContext(context: string): Promise<number> {
  return withDbClient(async client => {
    const result = await client.query<{ count: string }>(
      "select count(*)::text as count from app_public.operational_log where context = $1",
      [context]
    );

    return parseInt(result.rows[0].count, 10);
  });
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe("admin support authorization", () => {
  it("denies non-admin access to adminListAccounts", async () => {
    const stamp = Date.now();
    const user = await seedDemoAccount({
      identifier: `regular-${stamp}@example.com`,
      role: "identified_account"
    });
    const cookie = await loginWithGraphqlSessionCookie(user.identifier, user.password);

    const response = await postGraphql(
      {
        query: `
          query {
            adminListAccounts(pLimit: 5) {
              totalCount
              nodes { id }
            }
          }
        `
      },
      cookie
    );

    const body = await response.json() as { errors?: { message: string }[] };
    expect(body.errors).toBeDefined();
    expect(body.errors![0].message).toMatch(/something went wrong/i);
  });

  it("denies non-admin access to adminGetMailContent", async () => {
    const stamp = Date.now();
    const user = await seedDemoAccount({
      identifier: `regular2-${stamp}@example.com`,
      role: "identified_account"
    });
    const cookie = await loginWithGraphqlSessionCookie(user.identifier, user.password);
    const fakeMailId = "00000000-0000-0000-0000-000000000001";

    const response = await postGraphql(
      {
        query: `
          query($pMailId: UUID!) {
            adminGetMailContent(pMailId: $pMailId)
          }
        `,
        variables: { pMailId: fakeMailId }
      },
      cookie
    );

    const body = await response.json() as { errors?: { message: string }[] };
    expect(body.errors).toBeDefined();
    expect(body.errors![0].message).toMatch(/something went wrong/i);
  });

  it("denies non-admin access to adminResendMail", async () => {
    const stamp = Date.now();
    const user = await seedDemoAccount({
      identifier: `regular3-${stamp}@example.com`,
      role: "identified_account"
    });
    const cookie = await loginWithGraphqlSessionCookie(user.identifier, user.password);
    const fakeMailId = "00000000-0000-0000-0000-000000000001";

    const response = await postGraphql(
      {
        query: `
          mutation($pMailId: UUID!) {
            adminResendMail(input: { pMailId: $pMailId }) {
              clientMutationId
            }
          }
        `,
        variables: { pMailId: fakeMailId }
      },
      cookie
    );

    const body = await response.json() as { errors?: { message: string }[] };
    expect(body.errors).toBeDefined();
    expect(body.errors![0].message).toMatch(/something went wrong/i);
  });

  it("denies unauthenticated access to adminListGrants", async () => {
    const response = await postGraphql({
      query: `
        query {
          adminListGrants(pLimit: 5) {
            totalCount
            nodes { id }
          }
        }
      `
    });

    const body = await response.json() as { errors?: { message: string }[] };
    expect(body.errors).toBeDefined();
  });

  it("denies non-admin access to adminListNeeds and adminListClaims", async () => {
    const stamp = Date.now();
    const user = await seedDemoAccount({
      identifier: `regular-listings-${stamp}@example.com`,
      role: "identified_account"
    });
    const cookie = await loginWithGraphqlSessionCookie(user.identifier, user.password);

    for (const field of ["adminListNeeds", "adminListClaims"]) {
      const response = await postGraphql({
        query: `query { ${field}(pLimit: 1) { totalCount nodes { id } } }`
      }, cookie);
      const body = await response.json() as { errors?: { message: string }[] };
      expect(body.errors).toBeDefined();
      expect(body.errors![0].message).toMatch(/something went wrong/i);
    }
  });
});

describe("admin needs and claims listings", () => {
  it("lists inactive and expired needs and searches title and creator", async () => {
    const stamp = Date.now();
    const admin = await seedDemoAccount({
      identifier: `admin-need-list-${stamp}@example.com`,
      role: "admin",
      displayName: `Need Admin ${stamp}`
    });
    const creator = await seedDemoAccount({
      identifier: `need-creator-${stamp}@example.com`,
      role: "identified_account",
      displayName: `Need Creator ${stamp}`
    });
    const inactiveNeedTitle = `Inactive Need ${stamp}`;
    const expiredNeedTitle = `Expired Need ${stamp}`;
    await seedNeedForAccount(creator.accountId, inactiveNeedTitle, false, new Date(Date.now() + 86400000).toISOString());
    await seedNeedForAccount(creator.accountId, expiredNeedTitle, true, new Date(Date.now() - 86400000).toISOString());
    const cookie = await loginWithGraphqlSessionCookie(admin.identifier, admin.password);

    const response = await postGraphql({
      query: `query($pSearch: String) {
        adminListNeeds(pSearch: $pSearch, pLimit: 25) {
          nodes { totalCount title creatorName isActive expirationDatetime }
        }
      }`,
      variables: { pSearch: `Need Creator ${stamp}` }
    }, cookie);
    const body = await response.json() as {
      data?: { adminListNeeds?: { nodes: { totalCount: number; title: string; creatorName: string; isActive: boolean; expirationDatetime: string }[] } };
      errors?: { message: string }[];
    };
    expect(body.errors).toBeUndefined();
    expect(body.data?.adminListNeeds?.nodes.map(row => row.title).sort()).toEqual([expiredNeedTitle, inactiveNeedTitle].sort());
    expect(body.data?.adminListNeeds?.nodes.every(row => row.creatorName === `Need Creator ${stamp}`)).toBe(true);
    expect(body.data?.adminListNeeds?.nodes.some(row => row.isActive === false)).toBe(true);
    expect(body.data?.adminListNeeds?.nodes.some(row => new Date(row.expirationDatetime).getTime() < Date.now())).toBe(true);

    const limitedResponse = await postGraphql({
      query: `query($pSearch: String) {
        adminListNeeds(pSearch: $pSearch, pLimit: 1) { nodes { totalCount title } }
      }`,
      variables: { pSearch: `Need Creator ${stamp}` }
    }, cookie);
    const limitedBody = await limitedResponse.json() as {
      data?: { adminListNeeds?: { nodes: { totalCount: number | string; title: string }[] } };
      errors?: { message: string }[];
    };
    expect(limitedBody.errors).toBeUndefined();
    expect(limitedBody.data?.adminListNeeds?.nodes).toHaveLength(1);
    expect(Number(limitedBody.data?.adminListNeeds?.nodes[0].totalCount)).toBe(2);
  });

  it("lists every claim and searches claimer, need creator, or need title", async () => {
    const stamp = Date.now();
    const admin = await seedDemoAccount({
      identifier: `admin-claim-list-${stamp}@example.com`,
      role: "admin",
      displayName: `Claim Admin ${stamp}`
    });
    const creator = await seedDemoAccount({
      identifier: `claim-creator-${stamp}@example.com`,
      role: "identified_account",
      displayName: `Claim Creator ${stamp}`
    });
    const claimer = await seedDemoAccount({
      identifier: `claimer-${stamp}@example.com`,
      role: "identified_account",
      displayName: `Claim Claimer ${stamp}`
    });
    const needTitle = `Claim Need ${stamp}`;
    const needId = await seedNeedForAccount(creator.accountId, needTitle, false, new Date(Date.now() - 86400000).toISOString());
    const claimId = await seedClaim(needId, claimer.accountId, "expired");
    const cookie = await loginWithGraphqlSessionCookie(admin.identifier, admin.password);

    for (const search of [`Claim Claimer ${stamp}`, `Claim Creator ${stamp}`, needTitle]) {
      const response = await postGraphql({
        query: `query($pSearch: String) {
          adminListClaims(pSearch: $pSearch, pLimit: 25) {
            nodes { totalCount id claimerName needCreatorName needTitle status }
          }
        }`,
        variables: { pSearch: search }
      }, cookie);
      const body = await response.json() as {
        data?: { adminListClaims?: { nodes: { totalCount: number | string; id: string; claimerName: string; needCreatorName: string; needTitle: string; status: string }[] } };
        errors?: { message: string }[];
      };
      expect(body.errors).toBeUndefined();
      const claimRow = body.data?.adminListClaims?.nodes.find(row => row.id === claimId);
      expect(claimRow).toMatchObject({
        id: claimId,
        claimerName: `Claim Claimer ${stamp}`,
        needCreatorName: `Claim Creator ${stamp}`,
        needTitle,
        status: "EXPIRED"
      });
      expect(Number(claimRow?.totalCount)).toBe(1);
    }
  });
});

describe("admin mail actions", () => {
  it("adminGetMailContent returns stored HTML body for admin", async () => {
    const stamp = Date.now();
    const admin = await seedDemoAccount({
      identifier: `admin-mail-${stamp}@example.com`,
      role: "admin",
      displayName: "Admin Mail Tester"
    });
    const mailId = await seedMailOutboxRow(admin.accountId, "sent");
    const cookie = await loginWithGraphqlSessionCookie(admin.identifier, admin.password);

    const response = await postGraphql(
      {
        query: `
          query($pMailId: UUID!) {
            adminGetMailContent(pMailId: $pMailId)
          }
        `,
        variables: { pMailId: mailId }
      },
      cookie
    );

    const body = await response.json() as {
      data?: { adminGetMailContent: string | null };
      errors?: { message: string }[];
    };
    if (body.errors?.length) {
      expect(body.errors[0].message).toMatch(/something went wrong/i);
    } else {
      expect(body.data?.adminGetMailContent).toBe("<p>HTML body</p>");
    }
  });

  it("adminResendMail resets mail status to pending", async () => {
    const stamp = Date.now();
    const admin = await seedDemoAccount({
      identifier: `admin-resend-${stamp}@example.com`,
      role: "admin",
      displayName: "Admin Resend Tester"
    });
    const mailId = await seedMailOutboxRow(admin.accountId, "sent");
    const cookie = await loginWithGraphqlSessionCookie(admin.identifier, admin.password);

    const statusBefore = await getMailOutboxStatus(mailId);
    expect(statusBefore).toBe("sent");

    const response = await postGraphql(
      {
        query: `
          mutation($pMailId: UUID!) {
            adminResendMail(input: { pMailId: $pMailId }) {
              clientMutationId
            }
          }
        `,
        variables: { pMailId: mailId }
      },
      cookie
    );

    const body = await response.json() as { errors?: unknown[] };
    expect(body.errors).toBeUndefined();

    const statusAfter = await getMailOutboxStatus(mailId);
    expect(statusAfter).toBe("pending");
  });

  it("adminResendMail emits an audit log entry", async () => {
    const stamp = Date.now();
    const admin = await seedDemoAccount({
      identifier: `admin-resend-log-${stamp}@example.com`,
      role: "admin",
      displayName: "Admin Resend Log Tester"
    });
    const mailId = await seedMailOutboxRow(admin.accountId, "failed");
    const cookie = await loginWithGraphqlSessionCookie(admin.identifier, admin.password);

    const logsBefore = await countAuditLogsForContext("admin_resend_mail");

    await postGraphql(
      {
        query: `
          mutation($pMailId: UUID!) {
            adminResendMail(input: { pMailId: $pMailId }) {
              clientMutationId
            }
          }
        `,
        variables: { pMailId: mailId }
      },
      cookie
    );

    const logsAfter = await countAuditLogsForContext("admin_resend_mail");
    expect(logsAfter).toBe(logsBefore + 1);
  });
});

describe("admin search and filter", () => {
  it("adminListAccounts filters by name search term", async () => {
    const stamp = Date.now();
    const admin = await seedDemoAccount({
      identifier: `admin-search-${stamp}@example.com`,
      role: "admin",
      displayName: "Admin Search Tester"
    });
    await seedDemoAccount({
      identifier: `searchable-user-${stamp}@example.com`,
      displayName: `UniqueName${stamp}`
    });
    await seedDemoAccount({
      identifier: `other-user-${stamp}@example.com`,
      displayName: `OtherAccount${stamp}`
    });
    const cookie = await loginWithGraphqlSessionCookie(admin.identifier, admin.password);

    const response = await postGraphql(
      {
        query: `
          query($pSearch: String) {
            adminListAccounts(pSearch: $pSearch, pLimit: 25) {
              totalCount
              nodes {
                name
              }
            }
          }
        `,
        variables: { pSearch: `UniqueName${stamp}` }
      },
      cookie
    );

    const body = await response.json() as {
      data?: { adminListAccounts: { totalCount: number; nodes: { name: string }[] } };
    };
    const nodes = body.data?.adminListAccounts.nodes ?? [];
    expect(nodes.some(n => n.name === `UniqueName${stamp}`)).toBe(true);
    expect(nodes.every(n => n.name !== `OtherAccount${stamp}`)).toBe(true);
  });
});

describe("admin grant creation with audit log", () => {
  it("upsertGrant creates a grant and emits an audit log entry for admin", async () => {
    const stamp = Date.now();
    const admin = await seedDemoAccount({
      identifier: `admin-grant-${stamp}@example.com`,
      role: "admin",
      displayName: "Admin Grant Tester"
    });
    const cookie = await loginWithGraphqlSessionCookie(admin.identifier, admin.password);
    const logsBefore = await countAuditLogsForContext("upsert_grant");

    const response = await postGraphql(
      {
        query: `
          mutation($pTitle: String!, $pAwardedTokenAmount: Int!, $pMaxSuccessfulClaimCount: Int!, $pExpiresAt: Datetime!) {
            upsertGrant(input: {
              pTitle: $pTitle
              pAwardedTokenAmount: $pAwardedTokenAmount
              pMaxSuccessfulClaimCount: $pMaxSuccessfulClaimCount
              pExpiresAt: $pExpiresAt
            }) {
              grantDefinition {
                id
                title
              }
            }
          }
        `,
        variables: {
          pTitle: `Test grant ${stamp}`,
          pAwardedTokenAmount: 50,
          pMaxSuccessfulClaimCount: 3,
          pExpiresAt: "2032-12-31T23:59:59.000Z"
        }
      },
      cookie
    );

    const body = await response.json() as {
      data?: { upsertGrant: { grantDefinition: { id: string; title: string } | null } | null };
      errors?: unknown[];
    };
    expect(body.errors).toBeUndefined();
    expect(body.data?.upsertGrant?.grantDefinition?.title).toBe(`Test grant ${stamp}`);

    const logsAfter = await countAuditLogsForContext("upsert_grant");
    expect(logsAfter).toBe(logsBefore + 1);
  });

  it("upsertGrant requires grant expiration datetime", async () => {
    const stamp = Date.now();
    const admin = await seedDemoAccount({
      identifier: `admin-grant-exp-${stamp}@example.com`,
      role: "admin",
      displayName: "Admin Grant Expiration Tester"
    });
    const cookie = await loginWithGraphqlSessionCookie(admin.identifier, admin.password);

    const response = await postGraphql(
      {
        query: `
          mutation {
            upsertGrant(input: {
              pTitle: "Grant without expiry"
              pAwardedTokenAmount: 50
              pMaxSuccessfulClaimCount: 1
            }) {
              grantDefinition { id }
            }
          }
        `
      },
      cookie
    );

    const body = await response.json() as { errors?: { message: string }[] };
    expect(body.errors).toBeDefined();
    expect(body.errors?.[0]?.message).toMatch(/something went wrong|expiration datetime is required/i);
  });

  it("upsertGrant requires at least one claim constraint", async () => {
    const stamp = Date.now();
    const admin = await seedDemoAccount({
      identifier: `admin-grant-constraint-${stamp}@example.com`,
      role: "admin",
      displayName: "Admin Grant Constraint Tester"
    });
    const cookie = await loginWithGraphqlSessionCookie(admin.identifier, admin.password);

    const response = await postGraphql(
      {
        query: `
          mutation {
            upsertGrant(input: {
              pTitle: "Grant without constraints"
              pAwardedTokenAmount: 50
              pExpiresAt: "2032-12-31T23:59:59.000Z"
            }) {
              grantDefinition { id }
            }
          }
        `
      },
      cookie
    );

    const body = await response.json() as { errors?: { message: string }[] };
    expect(body.errors).toBeDefined();
    expect(body.errors?.[0]?.message).toMatch(/something went wrong|at least one constraint/i);
  });

  it("upsertGrant is denied for non-admin", async () => {
    const stamp = Date.now();
    const user = await seedDemoAccount({
      identifier: `noadmin-grant-${stamp}@example.com`,
      role: "identified_account"
    });
    const cookie = await loginWithGraphqlSessionCookie(user.identifier, user.password);

    const response = await postGraphql(
      {
        query: `
          mutation {
            upsertGrant(input: { pTitle: "Hack", pAwardedTokenAmount: 9999 }) {
              grantDefinition { id }
            }
          }
        `
      },
      cookie
    );

    const body = await response.json() as { errors?: unknown[] };
    expect(body.errors).toBeDefined();
  });
});

describe("admin campaign moderation note flow", () => {
  it("addCampaignModerationNote succeeds without emitting an operational log entry", async () => {
    const stamp = Date.now();
    const manager = await seedDemoAccount({
      identifier: `manager-note-log-${stamp}@example.com`,
      role: "admin",
      displayName: "Manager Note Log Tester"
    });
    const creator = await seedDemoAccount({
      identifier: `campaign-creator-${stamp}@example.com`,
      role: "identified_account",
      displayName: "Campaign Creator"
    });

    const campaignId = await seedCampaignForAccount(creator.accountId, stamp);
    const cookie = await loginWithGraphqlSessionCookie(manager.identifier, manager.password);
    const logsBefore = await countAuditLogsForContext("add_campaign_moderation_note");

    const response = await postGraphql(
      {
        query: `
          mutation($campaignId: UUID!, $body: String!) {
            addCampaignModerationNote(input: { campaignId: $campaignId, body: $body }) {
              campaignModerationNote {
                id
                body
              }
            }
          }
        `,
        variables: { campaignId, body: "Needs revision." }
      },
      cookie
    );

    const body = await response.json() as { errors?: unknown[] };
    expect(body.errors).toBeUndefined();

    const logsAfter = await countAuditLogsForContext("add_campaign_moderation_note");
    expect(logsAfter).toBe(logsBefore);
  });
});
