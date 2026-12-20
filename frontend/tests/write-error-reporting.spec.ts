import { gql } from "@apollo/client";
import * as Sentry from "@sentry/core";
import { reportWriteError } from "../src/monitoring/writeErrors";
import { sanitizeEvent } from "../src/monitoring/privacy";

jest.mock("@sentry/core", () => ({ captureException: jest.fn() }));
jest.mock("../src/i18n", () => ({ __esModule: true, default: { language: "en" } }));
jest.mock("../src/features/auth/events", () => ({ notifyAuthRequired: jest.fn() }));

describe("handled write monitoring", () => {
  beforeEach(() => jest.clearAllMocks());
  afterEach(() => jest.restoreAllMocks());

  it("captures a redacted error and safe operation context rather than user data", () => {
    const original = Object.assign(new Error("PRIVATE_MESSAGE"), { variables: { password: "PRIVATE_PASSWORD" } });
    reportWriteError("image-upload-failed", original);
    const [captured, context] = jest.mocked(Sentry.captureException).mock.calls[0]!;
    expect(captured).not.toBe(original);
    expect((captured as Error).message).toBe("Application write failed (details removed)");
    expect((captured as Error).stack).not.toContain("PRIVATE_MESSAGE");
    expect(captured).not.toHaveProperty("variables");
    expect(context).toEqual({ tags: { web_error_code: "image-upload-failed" }, fingerprint: ["{{ default }}", "image-upload-failed"] });
    reportWriteError("resource-save-failed", original);
    expect(Sentry.captureException).toHaveBeenCalledTimes(1);
  });

  it("only preserves allowlisted operation codes and reconstructs fingerprints", () => {
    const event = sanitizeEvent({ type: undefined, tags: { web_error_code: "CreateNeed", private: "secret" }, fingerprint: ["secret"] });
    expect(event.tags).toEqual({ web_error_code: "CreateNeed" });
    expect(event.fingerprint).toEqual(["{{ default }}", "CreateNeed"]);
    expect(sanitizeEvent({ type: undefined, tags: { web_error_code: "secret" }, fingerprint: ["secret"] })).not.toHaveProperty("tags");
    expect(sanitizeEvent({ type: undefined, tags: { web_error_code: "secret" }, fingerprint: ["secret"] })).not.toHaveProperty("fingerprint");
  });

  it("does not disrupt user error handling when Sentry capture fails", () => {
    jest.mocked(Sentry.captureException).mockImplementationOnce(() => { throw new Error("PRIVATE_SDK_ERROR"); });
    const output = jest.spyOn(console, "error").mockImplementation(() => {});
    expect(() => reportWriteError("need-save-failed", new Error("private"))).not.toThrow();
    expect(output).toHaveBeenCalledWith("[write-error] monitoring-failed", "need-save-failed");
  });

  it("only prints original details for local development", () => {
    jest.replaceProperty(process.env, "NODE_ENV", "development");
    const previousEnvironment = process.env.NEXT_PUBLIC_SENTRY_ENVIRONMENT;
    delete process.env.NEXT_PUBLIC_SENTRY_ENVIRONMENT;
    const output = jest.spyOn(console, "error").mockImplementation(() => {});
    const localError = new Error("local diagnostic");
    reportWriteError("need-save-failed", localError);
    expect(output).toHaveBeenCalledWith("[write-error]", "need-save-failed", localError);
    output.mockClear();
    process.env.NEXT_PUBLIC_SENTRY_ENVIRONMENT = "review";
    reportWriteError("need-save-failed", new Error("private"));
    expect(output).not.toHaveBeenCalled();
    if (previousEnvironment === undefined) delete process.env.NEXT_PUBLIC_SENTRY_ENVIRONMENT;
    else process.env.NEXT_PUBLIC_SENTRY_ENVIRONMENT = previousEnvironment;
  });

  it("reports GraphQL write errors, but not reads, operational logs or deferred fallback attempts", async () => {
    const fetchMock = jest.spyOn(globalThis, "fetch").mockResolvedValue(new Response(JSON.stringify({ errors: [{ message: "PRIVATE_GRAPHQL_ERROR" }] }), {
      headers: { "content-type": "application/json" }
    }));
    const { apolloClient } = await import("../src/services/graphql/client");
    const mutation = gql`mutation UpdateNeed { updateNeed { clientMutationId } }`;
    await expect(apolloClient.mutate({ mutation })).rejects.toThrow();
    expect(Sentry.captureException).toHaveBeenCalledTimes(1);
    expect(jest.mocked(Sentry.captureException).mock.calls[0]![1]).toMatchObject({ tags: { web_error_code: "UpdateNeed" } });

    await expect(apolloClient.mutate({ mutation, context: { deferWriteErrorReporting: true } })).rejects.toThrow();
    await expect(apolloClient.mutate({ mutation: gql`mutation WriteOperationalLog { writeOperationalLog { clientMutationId } }` })).rejects.toThrow();
    await expect(apolloClient.query({ query: gql`query ReadNeed { needById { id } }`, fetchPolicy: "network-only" })).rejects.toThrow();
    expect(Sentry.captureException).toHaveBeenCalledTimes(1);
    fetchMock.mockRestore();
  });

  it("deduplicates Apollo errors even when the screen receives a separate wrapper", async () => {
    jest.spyOn(globalThis, "fetch").mockResolvedValue(new Response(JSON.stringify({ errors: [{ message: "failure" }] }), {
      headers: { "content-type": "application/json" }
    }));
    const { apolloClient } = await import("../src/services/graphql/client");
    try {
      await apolloClient.mutate({ mutation: gql`mutation UpdateNeed { updateNeed { clientMutationId } }` });
      throw new Error("Expected mutation failure");
    } catch (error) {
      reportWriteError("need-save-failed", error);
    }
    expect(Sentry.captureException).toHaveBeenCalledTimes(1);
    expect(jest.mocked(Sentry.captureException).mock.calls[0]![1]).toMatchObject({ tags: { web_error_code: "UpdateNeed" } });
  });

  it("reports network errors from write operations", async () => {
    jest.spyOn(globalThis, "fetch").mockRejectedValue(new Error("PRIVATE_NETWORK_DETAILS"));
    const { apolloClient } = await import("../src/services/graphql/client");
    await expect(apolloClient.mutate({ mutation: gql`mutation SoftDeleteNeed { deleteNeed { clientMutationId } }` })).rejects.toThrow();
    expect(Sentry.captureException).toHaveBeenCalledTimes(1);
    const [captured, context] = jest.mocked(Sentry.captureException).mock.calls[0]!;
    expect((captured as Error).message).not.toContain("PRIVATE_NETWORK_DETAILS");
    expect(context).toMatchObject({ tags: { web_error_code: "SoftDeleteNeed" } });
  });

  it("deduplicates network errors caught after the Apollo link", async () => {
    jest.spyOn(globalThis, "fetch").mockRejectedValue(new Error("network down"));
    const { apolloClient } = await import("../src/services/graphql/client");
    try {
      await apolloClient.mutate({ mutation: gql`mutation UpdateNeed { updateNeed { clientMutationId } }` });
    } catch (error) {
      reportWriteError("need-save-failed", error);
    }
    expect(Sentry.captureException).toHaveBeenCalledTimes(1);
  });
});