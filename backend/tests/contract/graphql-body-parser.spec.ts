import { EventEmitter, once } from "node:events";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import express from "express";
import { buildSchema } from "graphql";
import createPostGraphileHttpRequestHandler from "postgraphile/build/postgraphile/http/createPostGraphileHttpRequestHandler";
import { createGraphqlBodyParser } from "../../src/postgraphile/graphqlBodyParser.js";
import { createGraphqlVersionGate } from "../../src/postgraphile/graphqlVersionGate.js";

const query = "query Resource($id: ID!) { resource(id: $id) }";
const variables = { id: "resource-123" };

describe("GraphQL request body parsing", () => {
  let server: Server;
  let baseUrl: string;
  const fakeClient = Object.assign(new EventEmitter(), { release: jest.fn(), query: jest.fn() });
  const schema = buildSchema("type Query { resource(id: ID!): String }");
  schema.getQueryType()!.getFields().resource!.resolve = (_source, args) => args.id;

  beforeAll(async () => {
    const handler = createPostGraphileHttpRequestHandler({
      getGqlSchema: async () => schema,
      pgPool: { connect: async () => fakeClient },
      disableQueryLog: true
    } as unknown as Parameters<typeof createPostGraphileHttpRequestHandler>[0]);
    const app = express();
    // The control models another listener draining a request while an async
    // middleware is pending; normal async middleware alone does not drain it.
    app.use("/control", (req, _res, next) => {
      req.resume();
      req.once("end", next);
    });
    app.use("/control", handler);
    app.use("/graphql", ...createGraphqlBodyParser());
    app.use("/graphql", (req, _res, next) => {
      req.resume();
      setImmediate(next);
    });
    app.use("/graphql", createGraphqlVersionGate(async () => ({ minIosSemver: "1.0.0", minAndroidSemver: "2.0.0" })));
    app.use(handler);
    server = createServer(app).listen(0, "127.0.0.1");
    await once(server, "listening");
    baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });

  afterAll(async () => {
    await new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
  });

  it("demonstrates the unreadable-stream error when another listener drains an unparsed body", async () => {
    const log = jest.spyOn(console, "error").mockImplementation(() => {});
    try {
      const response = await fetch(`${baseUrl}/control/graphql`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ query, variables })
      });
      expect(response.status).toBe(500);
      expect((await response.json()).errors[0].message).toBe("stream is not readable");
    } finally {
      log.mockRestore();
    }
  });

  it.each([
    ["application/json", JSON.stringify({ query, variables })],
    ["application/x-www-form-urlencoded", new URLSearchParams({ query, variables: JSON.stringify(variables) }).toString()],
    ["application/graphql", "{ resource(id: \"resource-123\") }"]
  ])("passes %s through PostGraphile after an asynchronous delay", async (contentType, body) => {
    const response = await fetch(`${baseUrl}/graphql`, {
      method: "POST",
      headers: { "content-type": contentType, "x-app-version": "1.0.16", "x-app-platform": "ios" },
      body
    });
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ data: { resource: "resource-123" } });
  });

  it("retains the platform-specific update response for old mobile clients", async () => {
    const response = await fetch(`${baseUrl}/graphql`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-app-version": "1.0.16", "x-app-platform": "android" },
      body: JSON.stringify({ query, variables })
    });
    expect(await response.json()).toEqual({ errors: [{
      message: "A newer version of the app is required to continue.",
      extensions: { code: "APP_UPDATE_REQUIRED", minimumVersion: "2.0.0" }
    }] });
  });

  it("keeps unversioned web requests working", async () => {
    const response = await fetch(`${baseUrl}/graphql`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ query, variables })
    });
    expect(await response.json()).toEqual({ data: { resource: "resource-123" } });
  });
});