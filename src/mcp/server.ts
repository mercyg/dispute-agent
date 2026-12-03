// MCP server that exposes the mock case-management API as tools.
// The agent (milestone 3) will connect to this over MCP instead of calling
// the store directly, the same way it would talk to a real internal system.

import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { CaseStore, InvalidStateError, NotFoundError } from "../api/caseStore.js";

type ToolResult = { content: { type: "text"; text: string }[]; isError?: boolean };

const ok = (value: unknown): ToolResult => ({
  content: [{ type: "text", text: JSON.stringify(value, null, 2) }],
});

const fail = (err: unknown): ToolResult => {
  const known = err instanceof NotFoundError || err instanceof InvalidStateError;
  return {
    content: [{ type: "text", text: known ? (err as Error).message : "Internal error" }],
    isError: true,
  };
};

function safely<A>(fn: (args: A) => unknown) {
  return async (args: A): Promise<ToolResult> => {
    try {
      return ok(fn(args));
    } catch (e) {
      return fail(e);
    }
  };
}

export function createDisputeServer(store: CaseStore): McpServer {
  const server = new McpServer({ name: "dispute-case-api", version: "0.1.0" });

  server.registerTool(
    "list_cases",
    {
      title: "List dispute cases",
      description: "List dispute cases with a one-line summary each. Optionally filter by status.",
      inputSchema: { status: z.enum(["open", "pending_info", "pending_review"]).optional() },
    },
    safely(({ status }) => store.listCases({ status })),
  );

  server.registerTool(
    "get_case",
    {
      title: "Get a dispute case",
      description:
        "Get one case: claim type, the customer's statement, status, notes, and the ids of the disputed transaction and customer.",
      inputSchema: { caseId: z.string().describe("e.g. CASE-1001") },
    },
    safely(({ caseId }) => store.getCase(caseId)),
  );

  server.registerTool(
    "get_transaction",
    {
      title: "Get a transaction",
      description: "Get one transaction: merchant, amount in cents, channel, country, device and IP country.",
      inputSchema: { transactionId: z.string().describe("e.g. TXN-0042") },
    },
    safely(({ transactionId }) => store.getTransaction(transactionId)),
  );

  server.registerTool(
    "get_customer",
    {
      title: "Get a customer",
      description: "Get a customer profile: tenure, prior disputes, home country, registered device.",
      inputSchema: { customerId: z.string().describe("e.g. CUST-007") },
    },
    safely(({ customerId }) => store.getCustomer(customerId)),
  );

  server.registerTool(
    "get_customer_history",
    {
      title: "Get customer transaction history",
      description: "Recent transactions for a customer, newest first. Defaults to the last 120 days.",
      inputSchema: {
        customerId: z.string(),
        days: z.number().int().min(1).max(365).optional(),
      },
    },
    safely(({ customerId, days }) => store.getCustomerHistory(customerId, days)),
  );

  server.registerTool(
    "get_evidence",
    {
      title: "Get case evidence",
      description:
        "Evidence gathered for a case (device checks, delivery tracking, cancellation records, merchant responses, ATM journals, login events). Each item has an id you can cite.",
      inputSchema: { caseId: z.string() },
    },
    safely(({ caseId }) => store.getEvidence(caseId)),
  );

  server.registerTool(
    "add_case_note",
    {
      title: "Add a case note",
      description: "Append an internal note to the case.",
      inputSchema: { caseId: z.string(), text: z.string().min(1).max(2000) },
    },
    safely(({ caseId, text }) => store.addNote(caseId, "agent", text)),
  );

  server.registerTool(
    "submit_recommendation",
    {
      title: "Submit a recommendation for human review",
      description:
        "Submit a recommended decision with a rationale and citations (evidence ids and policy ids). This does NOT resolve the case: it moves it to human review (or to pending_info for request_info).",
      inputSchema: {
        caseId: z.string(),
        decision: z.enum(["approve", "deny", "escalate", "request_info"]),
        rationale: z.string().min(1).max(4000),
        citations: z.array(z.string()).min(1).describe("Evidence ids and/or policy ids that support the rationale"),
      },
    },
    safely((args) => store.submitRecommendation(args.caseId, args)),
  );

  return server;
}
