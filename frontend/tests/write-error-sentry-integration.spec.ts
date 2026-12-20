import * as Sentry from "@sentry/nextjs";
import { sanitizeEvent } from "../src/monitoring/privacy";
import { reportWriteError } from "../src/monitoring/writeErrors";

it("sends handled write failures through the real Sentry client and privacy filter", async () => {
  const send = jest.fn().mockResolvedValue({ statusCode: 200 });
  Sentry.init({
    dsn: "https://public@example.invalid/1",
    defaultIntegrations: false,
    transport: () => ({ send, flush: async () => true }),
    beforeSend: event => sanitizeEvent(event)
  });

  reportWriteError("need-save-failed", Object.assign(new Error("PRIVATE_MESSAGE"), { variables: { password: "PRIVATE_PASSWORD" } }));
  await Sentry.flush(2000);
  expect(send).toHaveBeenCalledTimes(1);
  const envelope = send.mock.calls[0]![0];
  const serialized = JSON.stringify(envelope);
  expect(serialized).toContain("need-save-failed");
  expect(serialized).not.toContain("PRIVATE_MESSAGE");
  expect(serialized).not.toContain("PRIVATE_PASSWORD");
  expect(serialized).toContain("web_error_code");
  await Sentry.close(2000);
});