import { test } from "node:test";
import assert from "node:assert/strict";
import { CaseStore, NotFoundError, InvalidStateError } from "../src/api/caseStore.js";

const fixedNow = () => "2026-12-01T12:00:00.000Z";
const store = () => CaseStore.fromFile(undefined, fixedNow);

test("loads 30 open cases", () => {
  const cases = store().listCases();
  assert.equal(cases.length, 30);
  assert.ok(cases.every((c) => c.status === "open"));
});

test("get_case, transaction, customer, history and evidence resolve", () => {
  const s = store();
  const c = s.getCase("CASE-1001");
  const t = s.getTransaction(c.transactionId);
  assert.equal(t.customerId, c.customerId);
  assert.equal(s.getCustomer(c.customerId).id, c.customerId);
  const history = s.getCustomerHistory(c.customerId);
  assert.ok(history.length >= 5);
  assert.ok(history.every((x, i) => i === 0 || Date.parse(history[i - 1].postedAt) >= Date.parse(x.postedAt)));
  assert.ok(s.getEvidence("CASE-1001").length >= 1);
});

test("unknown ids throw NotFoundError", () => {
  const s = store();
  assert.throws(() => s.getCase("CASE-0"), NotFoundError);
  assert.throws(() => s.getCustomerHistory("CUST-999"), NotFoundError);
});

test("ground truth never leaks through the API", () => {
  const s = store();
  const blob = JSON.stringify(s.listCases().map((c) => ({ c: s.getCase(c.id), e: s.getEvidence(c.id) })));
  for (const word of ["expectedDecision", "ruleTags", "scenario"]) assert.ok(!blob.includes(word), word);
});

test("recommendation moves case to human review, never resolves it", () => {
  const s = store();
  const updated = s.submitRecommendation("CASE-1001", { decision: "approve", rationale: "x", citations: ["EV-0001"] });
  assert.equal(updated.status, "pending_review");
  assert.equal(updated.recommendation?.submittedAt, fixedNow());
  assert.throws(() => s.submitRecommendation("CASE-1001", { decision: "deny", rationale: "y", citations: ["EV-0001"] }), InvalidStateError);
});

test("request_info moves case to pending_info", () => {
  const s = store();
  assert.equal(s.submitRecommendation("CASE-1002", { decision: "request_info", rationale: "x", citations: ["EV-0001"] }).status, "pending_info");
});

test("store instances do not share mutable state", () => {
  const a = store();
  const b = store();
  a.addNote("CASE-1001", "agent", "hello");
  assert.equal(b.getCase("CASE-1001").notes.length, 0);
});
