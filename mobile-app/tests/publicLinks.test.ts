import { parsePublicLinkDestination } from "../src/services/deepLinks/publicLinks";

describe("parsePublicLinkDestination", () => {
  test.each([
    ["https://tope-la.com/accounts/account-123", { kind: "account", id: "account-123" }],
    ["https://www.tope-la.com/resources/resource-123", { kind: "resource", id: "resource-123" }],
    ["https://review.tope-la.com/needs/need-123", { kind: "need", id: "need-123" }],
    ["https://test.tope-la.com/campaigns/campaign-123", { kind: "campaign", id: "campaign-123" }],
    ["https://test.tope-la.com/app/resources/d2ff2e4d-0de6-4283-bbde-d19c14622f31", { kind: "resource", id: "d2ff2e4d-0de6-4283-bbde-d19c14622f31" }]
  ])("parses %s", (url, expected) => {
    expect(parsePublicLinkDestination(String(url))).toEqual(expected);
  });

  test.each([
    "http://tope-la.com/accounts/account-123",
    "https://example.com/accounts/account-123",
    "https://tope-la.com/accounts/",
    "topela://auth/google/callback"
  ])("rejects %s", (url) => {
    expect(parsePublicLinkDestination(url)).toBeNull();
  });
});
