// Entry point: run the case API as an MCP server over stdio.
//   npm run mcp
// Note: never write to stdout here except via the transport; stdout is the protocol channel.

import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { CaseStore } from "../api/caseStore.js";
import { createDisputeServer } from "./server.js";

const store = CaseStore.fromFile(process.env.DISPUTE_DATA_PATH);
const server = createDisputeServer(store);
await server.connect(new StdioServerTransport());
console.error("dispute-case-api MCP server running on stdio");
