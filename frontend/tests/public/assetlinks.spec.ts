import fs from "node:fs";
import path from "node:path";

describe("Android Digital Asset Links", () => {
  it("declares a complete Android app target with SHA-256 certificates", () => {
    const statements = JSON.parse(fs.readFileSync(
      path.join(process.cwd(), "public/.well-known/assetlinks.json"), "utf8"
    ));

    expect(statements.length).toBeGreaterThan(0);
    for (const statement of statements) {
      expect(statement.relation).toContain("delegate_permission/common.handle_all_urls");
      expect(statement.target).toMatchObject({ namespace: "android_app", package_name: "com.topela" });
      expect(statement.target.sha256_cert_fingerprints.length).toBeGreaterThan(0);
      for (const fingerprint of statement.target.sha256_cert_fingerprints) {
        expect(fingerprint).toMatch(/^(?:[A-F0-9]{2}:){31}[A-F0-9]{2}$/);
      }
    }
  });
});