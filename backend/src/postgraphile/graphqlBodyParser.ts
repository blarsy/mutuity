import express from "express";

// Match PostGraphile's body-parser types, options and default 100kb limit. Its
// parsers recognize the _body marker set by these middleware and won't reread
// the request stream. Keep this before the asynchronous GraphQL version gate.
export function createGraphqlBodyParser() {
  return [
    express.json(),
    express.urlencoded({ extended: false }),
    express.text({ type: "application/graphql" })
  ];
}