# dispute-agent

An AI agent that helps a fraud analyst work **disputed-transaction cases**, built in TypeScript on the Model Context Protocol (MCP).

The agent reads a case, gathers evidence, checks the applicable policy, and **recommends** a decision with citations. It never resolves a case itself: every recommendation goes to a human review queue.

> All data in this repo is **synthetic**. Policy retrieval (milestone 2) uses **public** documents only. No proprietary or employer data is used.

## Status

| # | Milestone | State |
|---|-----------|-------|
| 1 | Mock case API (as an MCP server) + 30 synthetic cases with ground truth | done |
| 2 | Retrieval over public dispute/regulation documents, with citations | planned |
| 3 | Agent loop: MCP tools + retrieval -> structured recommendation | planned |
| 4 | Audit log of every tool call and decision step | planned |
| 5 | Eval harness: score decisions, citations, and escalation behavior | planned |
| 6 | Demo + write-up | planned |

## Quick start

```bash
npm install
npm run generate   # regenerate data/cases.json and data/ground_truth.json (deterministic)
npm test           # 11 tests
npm run mcp        # run the case API as an MCP server over stdio
```

Use it from any MCP client, for example in a Claude Desktop config:

```json
{
  "mcpServers": {
    "dispute-case-api": {
      "command": "npx",
      "args": ["tsx", "/absolute/path/to/dispute-agent/src/mcp/stdio.ts"]
    }
  }
}
```

## MCP tools

| Tool | What it does |
|------|--------------|
| `list_cases` | Case summaries, optionally filtered by status |
| `get_case` | Claim type, customer statement, status, notes |
| `get_transaction` | Merchant, amount, channel, country, device, IP country |
| `get_customer` | Tenure, prior disputes, home country, registered device |
| `get_customer_history` | Recent transactions, newest first |
| `get_evidence` | Device checks, delivery tracking, cancellation records, merchant responses, ATM journals, login events (each has a citable id) |
| `add_case_note` | Append an internal note |
| `submit_recommendation` | Recommend approve / deny / escalate / request_info with rationale and citations. Moves the case to human review. Does **not** resolve it |

## Synthetic data

`npm run generate` builds 30 cases from 10 scenarios (3 variants each):
fraud (clear), friendly fraud, duplicate charge, subscription cancelled with / without proof, goods not received (delivered / not delivered), account takeover, late report, ATM short dispense.

Each case has a known correct decision in `data/ground_truth.json`. **The API never loads that file**; it exists only for the eval harness. A test checks that ground truth does not leak through any API response.

The dispute-window and other rules used in the ground truth are simplified for the synthetic data. Milestone 2 replaces them with citations to real public sources.

## Design choices

- **Human in the loop.** The agent can recommend, not decide.
- **Evidence is retrievable, not pre-loaded.** The agent has to go and look, like a real analyst.
- **Evidence ids are citable.** Recommendations must cite at least one evidence or policy id.
- **Deterministic data.** Seeded generator, so evals are reproducible.

## License

MIT
# dispute-agent
