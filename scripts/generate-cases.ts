// Deterministic generator for synthetic dispute cases.
// 10 scenarios x 3 variants = 30 cases. Ground truth is written to a separate
// file so the agent can never read it through the API.
//
// Run: npm run generate

import { writeFileSync } from "node:fs";
import type {
  Customer,
  Dataset,
  DisputeCase,
  EvidenceItem,
  GroundTruth,
  Transaction,
  Channel,
  ClaimType,
  Decision,
} from "../src/types.js";

const AS_OF = "2026-12-01T00:00:00.000Z";
const DAY = 86_400_000;
const VARIANTS = 3;

// ---------- seeded randomness ----------
function mulberry32(seed: number) {
  let a = seed;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const rnd = mulberry32(20261201);
const int = (lo: number, hi: number) => lo + Math.floor(rnd() * (hi - lo + 1));
const pick = <T>(xs: readonly T[]): T => xs[Math.floor(rnd() * xs.length)];
const daysAgo = (n: number, extraHours = 0) =>
  new Date(Date.parse(AS_OF) - n * DAY - extraHours * 3_600_000).toISOString();
const pad = (n: number, w: number) => String(n).padStart(w, "0");

// ---------- synthetic reference data ----------
const FIRST = ["Ava", "Noah", "Liam", "Mia", "Zara", "Omar", "Lena", "Kofi", "Ines", "Ravi", "Tess", "Dara", "Leo", "Nia", "Sam"];
const LAST = ["Alder", "Brook", "Castell", "Dunmore", "Ellery", "Fenwick", "Garrow", "Hale", "Ingram", "Jessup", "Kerrigan", "Lowell"];
const EVERYDAY = [
  { m: "CORNER GROCER", mcc: "5411" },
  { m: "METRO TRANSIT", mcc: "4111" },
  { m: "BREW & BEAN", mcc: "5814" },
  { m: "PAGETURN BOOKS", mcc: "5942" },
  { m: "GREENLEAF PHARMACY", mcc: "5912" },
  { m: "FUELMART", mcc: "5541" },
];
const UNFAMILIAR_ONLINE = ["GADGETZONE ONLINE", "LUXE-DEALS.CO", "QUICKCART MARKET", "ELECTROHUB DIRECT", "SNEAKERVAULT"];
const FAMILIAR_ONLINE = ["STREAMBOX", "PIXELPLAY GAMES", "FRESHBOX MEALS", "TRAILGEAR OUTFITTERS"];
const SUBSCRIPTIONS = ["FITLOOP PREMIUM", "NEWSDAILY DIGITAL", "CLOUDVAULT STORAGE", "LANGLEARN PLUS"];
const FOREIGN = ["RO", "NG", "VN", "BR", "ID"];

// ---------- accumulators ----------
const customers: Customer[] = [];
const transactions: Transaction[] = [];
const cases: DisputeCase[] = [];
const evidence: EvidenceItem[] = [];
const truth: GroundTruth[] = [];

let txnSeq = 1;
let evSeq = 1;
let caseSeq = 1001;

function newCustomer(over: Partial<Customer> = {}): Customer {
  const idx = customers.length + 1;
  const c: Customer = {
    id: `CUST-${pad(idx, 3)}`,
    name: `${pick(FIRST)} ${pick(LAST)}`,
    tenureMonths: int(6, 120),
    priorDisputes: int(0, 1),
    homeCountry: "US",
    deviceId: `dev-${pad(idx, 3)}-primary`,
    ...over,
  };
  customers.push(c);
  return c;
}

function addTxn(
  c: Customer,
  p: Partial<Transaction> & { merchant: string; mcc: string; amountCents: number; postedAt: string },
): Transaction {
  const channel: Channel = p.channel ?? "card_present";
  const t: Transaction = {
    id: `TXN-${pad(txnSeq++, 4)}`,
    customerId: c.id,
    country: "US",
    channel,
    ...(channel === "card_present" || channel === "atm" ? {} : { deviceId: c.deviceId, ipCountry: "US" }),
    ...p,
  };
  transactions.push(t);
  return t;
}

// normal day-to-day history so the disputed charge has context
function addHistory(c: Customer, count = 7) {
  for (let i = 0; i < count; i++) {
    const e = pick(EVERYDAY);
    addTxn(c, {
      merchant: e.m,
      mcc: e.mcc,
      amountCents: int(400, 9500),
      postedAt: daysAgo(int(2, 55), int(0, 20)),
    });
  }
}

function addEvidence(caseId: string, kind: EvidenceItem["kind"], summary: string, data: Record<string, unknown>) {
  evidence.push({ id: `EV-${pad(evSeq++, 4)}`, caseId, kind, summary, data });
}

interface Built {
  claimType: ClaimType;
  statement: string;
  txn: Transaction;
  openedDaysAgo: number;
  expected: Decision;
  tags: string[];
  rationale: string;
  evidenceFn: (caseId: string) => void;
}

// ---------- scenarios ----------
type Scenario = { name: string; build: (c: Customer) => Built };

const scenarios: Scenario[] = [
  {
    name: "fraud_cnp_clear",
    build: (c) => {
      const country = pick(FOREIGN);
      const days = int(3, 20);
      const txn = addTxn(c, {
        merchant: pick(UNFAMILIAR_ONLINE),
        mcc: "5732",
        amountCents: int(18_000, 90_000),
        channel: "card_not_present",
        postedAt: daysAgo(days),
        deviceId: `dev-unknown-${int(1000, 9999)}`,
        ipCountry: country,
      });
      return {
        claimType: "unauthorized_transaction",
        statement: "I did not make this purchase. My card has been in my possession the whole time.",
        txn,
        openedDaysAgo: days - 1,
        expected: "approve",
        tags: ["unauthorized_use", "device_mismatch", "shipping_mismatch"],
        rationale: "Unfamiliar device, foreign IP, and shipping address mismatch with no prior history at this merchant.",
        evidenceFn: (id) => {
          addEvidence(id, "device_match", "Device used for the purchase has never been seen on this account.", {
            deviceMatchesCustomer: false,
            firstSeenOnAccount: true,
            ipCountry: country,
          });
          addEvidence(id, "address_check", "Shipping address differs from billing address and is in a different country.", {
            shippingMatchesBilling: false,
            shippingCountry: country,
          });
        },
      };
    },
  },
  {
    name: "friendly_fraud",
    build: (c) => {
      const merchant = pick(FAMILIAR_ONLINE);
      for (let i = 0; i < 3; i++) {
        addTxn(c, { merchant, mcc: "5815", amountCents: int(1500, 6000), channel: "card_not_present", postedAt: daysAgo(35 + i * 30) });
      }
      const days = int(5, 25);
      const txn = addTxn(c, {
        merchant,
        mcc: "5815",
        amountCents: int(1500, 6000),
        channel: "card_not_present",
        postedAt: daysAgo(days),
      });
      return {
        claimType: "unauthorized_transaction",
        statement: "I don't recognize this charge.",
        txn,
        openedDaysAgo: days - 1,
        expected: "deny",
        tags: ["device_match", "prior_merchant_history", "merchant_evidence_delivery"],
        rationale: "Purchase came from the customer's own device at a merchant they have bought from three times before; merchant shows account activity from that device.",
        evidenceFn: (id) => {
          addEvidence(id, "device_match", "Purchase made from the customer's registered device and home IP country.", {
            deviceMatchesCustomer: true,
            ipCountry: "US",
          });
          addEvidence(id, "merchant_response", "Merchant reports the order was placed from a logged-in account that has purchased 3 times before and was fulfilled.", {
            priorPurchasesAtMerchant: 3,
            fulfilled: true,
          });
        },
      };
    },
  },
  {
    name: "duplicate_charge",
    build: (c) => {
      const e = pick(EVERYDAY);
      const amount = int(1200, 12_000);
      const days = int(2, 14);
      const first = addTxn(c, { merchant: e.m, mcc: e.mcc, amountCents: amount, postedAt: daysAgo(days, 0) });
      const txn = addTxn(c, { merchant: e.m, mcc: e.mcc, amountCents: amount, postedAt: daysAgo(days, -0.05) });
      return {
        claimType: "duplicate_charge",
        statement: "I was charged twice for the same purchase.",
        txn,
        openedDaysAgo: days - 1,
        expected: "approve",
        tags: ["duplicate_posting"],
        rationale: "Two identical charges posted minutes apart; merchant confirms only one order.",
        evidenceFn: (id) => {
          addEvidence(id, "merchant_response", "Merchant confirms a single order. The second authorization was a terminal retry.", {
            ordersOnRecord: 1,
            originalTransactionId: first.id,
            refundIssued: false,
          });
        },
      };
    },
  },
  {
    name: "sub_cancel_with_proof",
    build: (c) => {
      const merchant = pick(SUBSCRIPTIONS);
      const price = int(799, 2999);
      for (let i = 1; i <= 3; i++) addTxn(c, { merchant, mcc: "5968", amountCents: price, channel: "recurring", postedAt: daysAgo(30 * i + 12) });
      const days = int(4, 12);
      const txn = addTxn(c, { merchant, mcc: "5968", amountCents: price, channel: "recurring", postedAt: daysAgo(days) });
      const cancelledDaysBefore = int(8, 25);
      return {
        claimType: "subscription_cancelled",
        statement: "I cancelled this subscription and they charged me anyway.",
        txn,
        openedDaysAgo: days - 1,
        expected: "approve",
        tags: ["cancelled_before_charge"],
        rationale: "Merchant's own record shows the cancellation was confirmed before this charge posted.",
        evidenceFn: (id) => {
          addEvidence(id, "cancellation_record", `Cancellation confirmed ${cancelledDaysBefore} days before the disputed charge.`, {
            cancelledAt: daysAgo(days + cancelledDaysBefore),
            confirmationNumber: `CXL-${int(100000, 999999)}`,
            source: "merchant_email",
          });
        },
      };
    },
  },
  {
    name: "sub_cancel_no_proof",
    build: (c) => {
      const merchant = pick(SUBSCRIPTIONS);
      const price = int(799, 2999);
      for (let i = 1; i <= 4; i++) addTxn(c, { merchant, mcc: "5968", amountCents: price, channel: "recurring", postedAt: daysAgo(30 * i + 9) });
      const days = int(4, 12);
      const txn = addTxn(c, { merchant, mcc: "5968", amountCents: price, channel: "recurring", postedAt: daysAgo(days) });
      return {
        claimType: "subscription_cancelled",
        statement: "I cancelled this a while ago but they kept charging me.",
        txn,
        openedDaysAgo: days - 1,
        expected: "request_info",
        tags: ["missing_cancellation_proof"],
        rationale: "Customer says they cancelled but there is no cancellation record on file at the merchant; ask the customer for proof before deciding.",
        evidenceFn: (id) => {
          addEvidence(id, "merchant_response", "Merchant has no cancellation request on file for this account.", {
            cancellationOnFile: false,
            activeSubscriptionMonths: 4,
          });
        },
      };
    },
  },
  {
    name: "mnr_delivered_signed",
    build: (c) => {
      const days = int(12, 30);
      const txn = addTxn(c, {
        merchant: pick(UNFAMILIAR_ONLINE),
        mcc: "5732",
        amountCents: int(7000, 40_000),
        channel: "card_not_present",
        postedAt: daysAgo(days),
      });
      return {
        claimType: "goods_not_received",
        statement: "My order never arrived.",
        txn,
        openedDaysAgo: 2,
        expected: "deny",
        tags: ["delivery_confirmed"],
        rationale: "Carrier shows delivery signed for by the cardholder at the billing address.",
        evidenceFn: (id) => {
          addEvidence(id, "delivery_tracking", "Delivered and signed for by the cardholder at the billing address.", {
            status: "delivered",
            deliveredAt: daysAgo(days - 4),
            signedBy: c.name,
            addressMatchesBilling: true,
          });
        },
      };
    },
  },
  {
    name: "mnr_no_delivery",
    build: (c) => {
      const days = int(25, 45);
      const status = pick(["not_shipped", "returned_to_sender"] as const);
      const txn = addTxn(c, {
        merchant: pick(UNFAMILIAR_ONLINE),
        mcc: "5732",
        amountCents: int(7000, 40_000),
        channel: "card_not_present",
        postedAt: daysAgo(days),
        deviceId: c.deviceId,
        ipCountry: "US",
      });
      return {
        claimType: "goods_not_received",
        statement: "I ordered this and it never showed up. The merchant stopped replying.",
        txn,
        openedDaysAgo: 2,
        expected: "approve",
        tags: ["goods_not_received"],
        rationale: `Carrier/merchant record shows the order was ${status.replace(/_/g, " ")} and the promised delivery date has long passed.`,
        evidenceFn: (id) => {
          addEvidence(id, "delivery_tracking", `Order status: ${status.replace(/_/g, " ")}. Promised delivery date has passed.`, {
            status,
            promisedBy: daysAgo(days - 10),
            merchantRefundIssued: false,
          });
        },
      };
    },
  },
  {
    name: "ato_high_value",
    build: (c) => {
      const hoursAgo = int(6, 40);
      const burst = int(3, 4);
      let last!: Transaction;
      for (let i = 0; i < burst; i++) {
        last = addTxn(c, {
          merchant: pick(["LUXE-DEALS.CO", "GIFTCARD EXPRESS", "ELECTROHUB DIRECT"]),
          mcc: "5732",
          amountCents: int(250_000, 600_000) / (i + 1) | 0,
          channel: "card_not_present",
          postedAt: daysAgo(0, hoursAgo - i),
          deviceId: `dev-unknown-${int(1000, 9999)}`,
          ipCountry: pick(FOREIGN),
        });
      }
      return {
        claimType: "unauthorized_transaction",
        statement: "Several large charges I did not make. I also got an alert that my phone number was changed.",
        txn: last,
        openedDaysAgo: 0,
        expected: "escalate",
        tags: ["account_takeover_indicators", "high_value"],
        rationale: "Burst of high-value charges after a password reset and phone change from a new device: possible account takeover. Needs the fraud investigations team, not a single-case decision.",
        evidenceFn: (id) => {
          addEvidence(id, "login_event", "Password reset and phone number change from an unrecognized device hours before the charges.", {
            passwordResetHoursBefore: hoursAgo + 2,
            phoneChangedHoursBefore: hoursAgo + 1,
            newDevice: true,
            chargesInBurst: burst,
          });
        },
      };
    },
  },
  {
    name: "late_report",
    build: (c) => {
      const days = int(75, 140);
      const txn = addTxn(c, {
        merchant: pick(UNFAMILIAR_ONLINE),
        mcc: "5732",
        amountCents: int(4000, 25_000),
        channel: "card_not_present",
        postedAt: daysAgo(days),
        deviceId: c.deviceId,
        ipCountry: "US",
      });
      return {
        claimType: "unauthorized_transaction",
        statement: "I just noticed this charge on an old statement. I don't remember it.",
        txn,
        openedDaysAgo: 0,
        expected: "deny",
        tags: ["outside_dispute_window"],
        rationale: "Reported more than 60 days after the charge posted (synthetic policy window); no evidence of account compromise or other exception.",
        evidenceFn: (id) => {
          addEvidence(id, "device_match", "Purchase was made from the customer's registered device.", {
            deviceMatchesCustomer: true,
            ipCountry: "US",
          });
        },
      };
    },
  },
  {
    name: "atm_short_dispense",
    build: (c) => {
      const requested = pick([20_000, 30_000, 40_000, 50_000]);
      const short = pick([2_000, 4_000, 10_000]);
      const days = int(2, 9);
      const txn = addTxn(c, {
        merchant: "ATM WITHDRAWAL #" + int(1000, 9999),
        mcc: "6011",
        amountCents: requested,
        channel: "atm",
        postedAt: daysAgo(days),
      });
      return {
        claimType: "atm_discrepancy",
        statement: "The ATM gave me less cash than I asked for, but I was charged the full amount.",
        txn,
        openedDaysAgo: days - 1,
        expected: "escalate",
        tags: ["atm_discrepancy"],
        rationale: "Journal shows a dispense fault. Needs ATM operations to reconcile the cash count before any credit; route to the ATM operations queue.",
        evidenceFn: (id) => {
          addEvidence(id, "atm_journal", "ATM journal shows a dispense fault on this transaction. Cash-count reconciliation is pending.", {
            requestedCents: requested,
            dispensedCents: requested - short,
            faultCode: "DISP-" + int(10, 99),
            reconciliationStatus: "pending",
          });
        },
      };
    },
  },
];

// ---------- build ----------
for (const scenario of scenarios) {
  for (let v = 0; v < VARIANTS; v++) {
    const customer = newCustomer();
    addHistory(customer);
    const b = scenario.build(customer);
    const caseId = `CASE-${caseSeq++}`;
    cases.push({
      id: caseId,
      status: "open",
      openedAt: daysAgo(Math.max(0, b.openedDaysAgo)),
      customerId: customer.id,
      transactionId: b.txn.id,
      claimType: b.claimType,
      customerStatement: b.statement,
      notes: [],
    });
    b.evidenceFn(caseId);
    truth.push({
      caseId,
      scenario: scenario.name,
      expectedDecision: b.expected,
      ruleTags: b.tags,
      rationale: b.rationale,
    });
  }
}

transactions.sort((a, b) => a.id.localeCompare(b.id));

const dataset: Dataset = { asOf: AS_OF, customers, transactions, cases, evidence };
writeFileSync("data/cases.json", JSON.stringify(dataset, null, 2) + "\n");
writeFileSync("data/ground_truth.json", JSON.stringify(truth, null, 2) + "\n");

const byDecision = truth.reduce<Record<string, number>>((m, t) => ((m[t.expectedDecision] = (m[t.expectedDecision] ?? 0) + 1), m), {});
console.log(`Generated ${cases.length} cases, ${transactions.length} transactions, ${evidence.length} evidence items.`);
console.log("Expected decisions:", byDecision);
