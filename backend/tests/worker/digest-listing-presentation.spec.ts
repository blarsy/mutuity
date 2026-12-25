import { readFileSync } from "node:fs";
import path from "node:path";

import { buildDigestContent, type DigestListingDetail, type PendingDigestItem } from "../../src/worker/tasks/issue-notification-digests";

const origin = "https://review.tope-la.com";
const resourceId = "9183244f-b0fc-4952-80ea-e5b33ffa363e";
const accountId = "ad7a1b34-0754-493f-9627-735f5526ae88";
const resourceItem: PendingDigestItem = {
  id: "a730acd2-1540-4f36-a860-ad267a5390b7",
  event_category: "new_resource_added",
  created_at: "2026-12-25T08:00:00.000Z",
  payload: {
    title: "New resource added near you",
    body: "Original snapshot title",
    data: { resource_id: resourceId }
  }
};
const listing: DigestListingDetail = {
  digest_item_id: resourceItem.id,
  event_category: "new_resource_added",
  listing_id: resourceId,
  listing_title: "Fresh apples & <pears>",
  image_url: "https://res.cloudinary.com/example/image/upload/apples.jpg?x=1&y=2",
  creator_account_id: accountId,
  creator_display_name: "Alex <Morgan>"
};

const listingUrl = `${origin}/app/resources/${resourceId}`;
const creatorUrl = `${origin}/app/accounts/${accountId}`;

describe("digest listing email presentation", () => {
  it("keeps the canonical SQL and migration identical", () => {
    const root = path.resolve(__dirname, "../../..");
    const canonical = readFileSync(path.join(root, "database/functions/notification/digest_listing_details.sql"), "utf8").trim();
    const migration = readFileSync(path.join(root, "database/migrations/193_digest_listing_presentation.sql"), "utf8").trim();
    expect(migration).toBe(`begin;\n\n${canonical}\n\ncommit;`);
  });

  it("renders an escaped, clickable listing card, safe image, and creator link", () => {
    const content = buildDigestContent("en", [resourceItem], new Map([[resourceItem.id, listing]]), origin);

    expect(content.html).toContain(`<a href="${listingUrl}"`);
    expect(content.html).toContain(`href="${creatorUrl}"`);
    expect(content.html).toContain("Fresh apples &amp; &lt;pears&gt;");
    expect(content.html).toContain("Alex &lt;Morgan&gt;");
    expect(content.html).toContain("src=\"https://res.cloudinary.com/example/image/upload/apples.jpg?x=1&amp;y=2\"");
    expect(content.html).not.toContain("Original snapshot title");
    expect(content.text).toContain(`Fresh apples & <pears> — By Alex <Morgan>`);
    expect(content.text).toContain(`  ${listingUrl}`);
    expect(content.text).toContain(`  ${creatorUrl}`);
  });

  it("renders no image for absent or unsafe image URLs while retaining links", () => {
    for (const imageUrl of [null, "http://localhost/image.png", "javascript:alert(1)", "https://user:pass@example.com/image.png"]) {
      const content = buildDigestContent("en", [resourceItem], new Map([[resourceItem.id, { ...listing, image_url: imageUrl }]]), origin);
      expect(content.html).not.toContain("<img ");
      expect(content.html).toContain(`href="${listingUrl}"`);
      expect(content.html).toContain(`href="${creatorUrl}"`);
    }
  });

  it("uses French copy and a safe creator fallback", () => {
    const content = buildDigestContent("fr", [{ ...resourceItem, event_category: "new_need_added" }], new Map([[
      resourceItem.id,
      { ...listing, event_category: "new_need_added", creator_display_name: null }
    ]]), origin);

    expect(content.html).toContain("Par <a");
    expect(content.html).toContain("Un membre");
    expect(content.html).toContain(`${origin}/app/needs/${resourceId}`);
    expect(content.text).toContain("Par Un membre");
  });

  it("escapes legacy generic digest content too", () => {
    const item: PendingDigestItem = {
      ...resourceItem,
      event_category: "new_chat_message_received",
      payload: { title: "<script>alert('x')</script>", body: "A & B" }
    };
    const content = buildDigestContent("en", [item], new Map(), origin);

    expect(content.html).toContain("&lt;script&gt;alert(&#39;x&#39;)&lt;/script&gt;");
    expect(content.html).toContain("A &amp; B");
    expect(content.html).not.toContain("<script>");
  });

  it("rejects unsafe public site origins", () => {
    const original = process.env.MAIL_WEB_APP_URL;
    process.env.MAIL_WEB_APP_URL = "javascript:alert(1)";
    try {
      expect(() => buildDigestContent("en", [resourceItem], new Map([[resourceItem.id, listing]]))).toThrow("MAIL_WEB_APP_URL");
    } finally {
      if (original === undefined) delete process.env.MAIL_WEB_APP_URL;
      else process.env.MAIL_WEB_APP_URL = original;
    }
  });
});
