// Mock case-management API. This is the "system of record" the agent talks to.
// It loads the synthetic dataset and NEVER loads ground truth.

import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";
import type {
  CaseStatus,
  Customer,
  Dataset,
  Decision,
  DisputeCase,
  EvidenceItem,
  Recommendation,
  Transaction,
} from "../types.js";

export class NotFoundError extends Error {
  constructor(kind: string, id: string) {
    super(`${kind} not found: ${id}`);
    this.name = "NotFoundError";
  }
}

export class InvalidStateError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "InvalidStateError";
  }
}

export interface CaseSummary {
  id: string;
  status: CaseStatus;
  openedAt: string;
  claimType: DisputeCase["claimType"];
  amountCents: number;
  merchant: string;
}

const here = dirname(fileURLToPath(import.meta.url));
export const DEFAULT_DATA_PATH = resolve(here, "../../data/cases.json");

export class CaseStore {
  private data: Dataset;
  private now: () => string;

  constructor(data: Dataset, now: () => string = () => new Date().toISOString()) {
    // Deep copy so a store instance owns its mutable state.
    this.data = structuredClone(data);
    this.now = now;
  }

  static fromFile(path = DEFAULT_DATA_PATH, now?: () => string): CaseStore {
    const data = JSON.parse(readFileSync(path, "utf8")) as Dataset;
    return new CaseStore(data, now);
  }

  get asOf(): string {
    return this.data.asOf;
  }

  listCases(filter: { status?: CaseStatus } = {}): CaseSummary[] {
    return this.data.cases
      .filter((c) => !filter.status || c.status === filter.status)
      .map((c) => {
        const t = this.getTransaction(c.transactionId);
        return {
          id: c.id,
          status: c.status,
          openedAt: c.openedAt,
          claimType: c.claimType,
          amountCents: t.amountCents,
          merchant: t.merchant,
        };
      });
  }

  getCase(id: string): DisputeCase {
    const c = this.data.cases.find((x) => x.id === id);
    if (!c) throw new NotFoundError("Case", id);
    return structuredClone(c);
  }

  getTransaction(id: string): Transaction {
    const t = this.data.transactions.find((x) => x.id === id);
    if (!t) throw new NotFoundError("Transaction", id);
    return structuredClone(t);
  }

  getCustomer(id: string): Customer {
    const c = this.data.customers.find((x) => x.id === id);
    if (!c) throw new NotFoundError("Customer", id);
    return structuredClone(c);
  }

  /** Customer's transactions, newest first, within the last `days` days of the dataset's "as of" date. */
  getCustomerHistory(customerId: string, days = 120): Transaction[] {
    this.getCustomer(customerId); // throws if unknown
    const cutoff = Date.parse(this.data.asOf) - days * 86_400_000;
    return this.data.transactions
      .filter((t) => t.customerId === customerId && Date.parse(t.postedAt) >= cutoff)
      .sort((a, b) => Date.parse(b.postedAt) - Date.parse(a.postedAt))
      .map((t) => structuredClone(t));
  }

  getEvidence(caseId: string): EvidenceItem[] {
    this.getCase(caseId); // throws if unknown
    return this.data.evidence.filter((e) => e.caseId === caseId).map((e) => structuredClone(e));
  }

  addNote(caseId: string, author: string, text: string): DisputeCase {
    const c = this.mutableCase(caseId);
    c.notes.push({ at: this.now(), author, text });
    return structuredClone(c);
  }

  /**
   * The agent can only RECOMMEND. It cannot resolve a case: the case moves to
   * a human review queue and a person makes the final call.
   */
  submitRecommendation(
    caseId: string,
    input: { decision: Decision; rationale: string; citations: string[] },
  ): DisputeCase {
    const c = this.mutableCase(caseId);
    if (c.status === "pending_review") {
      throw new InvalidStateError(`Case ${caseId} already has a recommendation awaiting human review`);
    }
    const rec: Recommendation = { ...input, submittedAt: this.now() };
    c.recommendation = rec;
    c.status = input.decision === "request_info" ? "pending_info" : "pending_review";
    return structuredClone(c);
  }

  private mutableCase(id: string): DisputeCase {
    const c = this.data.cases.find((x) => x.id === id);
    if (!c) throw new NotFoundError("Case", id);
    return c;
  }
}
