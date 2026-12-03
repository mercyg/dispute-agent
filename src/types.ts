// Domain types for the mock case-management system.
// All data is synthetic. Ground truth lives in a separate file and is never
// exposed through the API (it is only for the eval harness, milestone 5).

export type Channel = "card_present" | "card_not_present" | "recurring" | "atm";

export type ClaimType =
  | "unauthorized_transaction"
  | "duplicate_charge"
  | "subscription_cancelled"
  | "goods_not_received"
  | "atm_discrepancy";

export type Decision = "approve" | "deny" | "escalate" | "request_info";

export type CaseStatus = "open" | "pending_info" | "pending_review";

export interface Customer {
  id: string;
  name: string;
  tenureMonths: number;
  priorDisputes: number;
  homeCountry: string;
  deviceId: string;
}

export interface Transaction {
  id: string;
  customerId: string;
  postedAt: string; // ISO timestamp
  merchant: string;
  mcc: string;
  amountCents: number;
  channel: Channel;
  country: string;
  deviceId?: string;
  ipCountry?: string;
}

export type EvidenceKind =
  | "device_match"
  | "address_check"
  | "delivery_tracking"
  | "cancellation_record"
  | "merchant_response"
  | "atm_journal"
  | "login_event";

export interface EvidenceItem {
  id: string;
  caseId: string;
  kind: EvidenceKind;
  summary: string;
  data: Record<string, unknown>;
}

export interface CaseNote {
  at: string;
  author: string;
  text: string;
}

export interface Recommendation {
  decision: Decision;
  rationale: string;
  citations: string[]; // evidence ids and/or policy ids the rationale relies on
  submittedAt: string;
}

export interface DisputeCase {
  id: string;
  status: CaseStatus;
  openedAt: string;
  customerId: string;
  transactionId: string;
  claimType: ClaimType;
  customerStatement: string;
  notes: CaseNote[];
  recommendation?: Recommendation;
}

export interface Dataset {
  asOf: string;
  customers: Customer[];
  transactions: Transaction[];
  cases: DisputeCase[];
  evidence: EvidenceItem[];
}

export interface GroundTruth {
  caseId: string;
  scenario: string;
  expectedDecision: Decision;
  ruleTags: string[];
  rationale: string;
}
