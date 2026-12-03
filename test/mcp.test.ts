import { test } from "node:test";
import assert from "node:assert/strict";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { CaseStore } from "../src/api/caseStore.js";
import { createDisputeServer } from "../src/mcp/server.js";

async function connect() {
  const server = createDisputeServer(CaseStore.fromFile());
  const client = new Client({ name: "test", version: "0.0.0" });
  const [a, b] = InMemoryTransport.createLinkedPair();
  await Promise.all([server.connect(a), client.connect(b)]);
  return client;
}

const text = (r: any) => r.content[0].text as string;

test("lists the 8 case tools", async () => {
  const client = await connect();
  const names = (await client.listTools()).tools.map((t) => t.name).sort();
  assert.deepEqual(names, [
    "add_case_note", "get_case", "get_customer", "get_customer_history",
    "get_evidence", "get_transaction", "list_cases", "submit_recommendation",
  ]);
});

test("get_case returns case JSON", async () => {
  const client = await connect();
  const r = await client.callTool({ name: "get_case", arguments: { caseId: "CASE-1001" } });
  assert.equal(JSON.parse(text(r)).id, "CASE-1001");
});

test("unknown case returns an error result, not a crash", async () => {
  const client = await connect();
  const r: any = await client.callTool({ name: "get_case", arguments: { caseId: "NOPE" } });
  assert.equal(r.isError, true);
  assert.match(text(r), /not found/);
});

test("submit_recommendation requires at least one citation", async () => {
  const client = await connect();
  const r: any = await client.callTool({
    name: "submit_recommendation",
    arguments: { caseId: "CASE-1001", decision: "approve", rationale: "x", citations: [] },
  });
  assert.equal(r.isError, true);
});
