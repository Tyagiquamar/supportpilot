export const INTENTS = [
  "ORDER_STATUS",
  "REFUND_REQUEST",
  "CANCELLATION_REQUEST",
  "DAMAGED_ITEM",
  "WRONG_ITEM_RECEIVED",
  "ADDRESS_CHANGE",
  "SHIPPING_DELAY",
  "LOST_PACKAGE",
  "BILLING_DISPUTE",
  "WARRANTY_CLAIM",
  "EXCHANGE_OUT_OF_STOCK",
  "PRICE_DISPUTE",
  "POLICY_QUESTION",
] as const;
export type Intent = (typeof INTENTS)[number];

export const ORDER_STATUSES = [
  "pending",
  "paid",
  "processing",
  "shipped",
  "delivered",
  "cancelled",
  "refunded",
] as const;
export type OrderStatus = (typeof ORDER_STATUSES)[number];

export type CustomerTier = "standard" | "silver" | "premium";

export type TicketStatus = "open" | "pending" | "closed";

export interface User {
  id: string;
  name: string;
  email: string;
  role: "agent" | "senior_agent" | "admin";
}

export interface Customer {
  id: string;
  name: string;
  email: string;
  tier: CustomerTier;
  lifetimeValueCents: number;
  createdAt: string;
}

export interface OrderItem {
  id: string;
  productId: string;
  name: string;
  sku: string;
  qty: number;
  unitPriceCents: number;
  finalSale: boolean;
}

export interface Order {
  id: string;
  orderNumber: string;
  customerId: string;
  status: OrderStatus;
  placedAt: string;
  currency: string;
  subtotalCents: number;
  shippingCents: number;
  taxCents: number;
  totalCents: number;
  carrier: string | null;
  trackingCode: string | null;
  estimatedDelivery: string | null;
  deliveredAt: string | null;
  shippingAddress: Record<string, unknown> | null;
  items: OrderItem[];
}

export interface Product {
  id: string;
  sku: string;
  name: string;
  priceCents: number;
  finalSale: boolean;
}

export interface InventoryInfo {
  sku: string;
  productName: string;
  available: number;
  warehouse: string;
  restockEta: string | null;
}

export interface PolicyChunk {
  id: string;
  code: string;
  doc: string;
  title: string;
  body: string;
  tags: string[];
  updatedAt: string;
}

export interface ScoredPolicy {
  policy: PolicyChunk;
  score: number;
  via: "pgvector" | "js-fallback";
}

export interface Ticket {
  id: string;
  ref: string;
  customerId: string;
  subject: string;
  body: string;
  channel: "email" | "chat" | "web_form";
  status: TicketStatus;
  priority: "low" | "normal" | "high";
  trustFlagged: boolean;
  injectionPatterns: string[];
  createdAt: string;
  customer?: Customer;
}

export type ToolName =
  | "lookup_order"
  | "check_inventory"
  | "search_policy"
  | "refund_preview"
  | "cancel_order_preview";

export type ToolKind = "read" | "write";

export interface TraceSpan {
  seq: number;
  kind: "classify" | "retrieve" | "tool" | "draft" | "score" | "guard";
  name: string;
  input: unknown;
  output: unknown;
  tokensIn: number;
  tokensOut: number;
  costMicroUsd: number;
  latencyMs: number;
  startedAt: string;
}

export type ActionStatus =
  | "proposed"
  | "approved"
  | "rejected"
  | "executed"
  | "executed_simulated"
  | "blocked_by_guard";

export interface SuggestedAction {
  id: string;
  runId: string;
  ticketId: string;
  tool: Extract<ToolName, "refund_preview" | "cancel_order_preview">;
  params: Record<string, unknown>;
  effectSummary: string;
  risk: "low" | "medium" | "high";
  requiresApproval: boolean;
  status: ActionStatus;
  createdByAi: boolean;
  decidedBy: string | null;
  decidedByName: string | null;
  decidedAt: string | null;
  executedResult: Record<string, unknown> | null;
  createdAt: string;
}

export interface EvidenceRef {
  kind: "order" | "policy" | "inventory";
  refId: string;
  label: string;
  snippet: string;
  score: number | null;
}

export interface UnsupportedClaim {
  claim: string;
  sentence: string;
  kind: "amount" | "percent" | "date" | "code" | "duration";
}

export interface RunResult {
  id: string;
  ticketId: string;
  status: "completed" | "failed";
  intent: Intent;
  intentConfidence: number;
  confidence: number;
  confidenceBreakdown: Record<string, number>;
  draftResponse: string;
  citations: string[];
  unsupportedClaims: UnsupportedClaim[];
  evidence: EvidenceRef[];
  suggestedActions: SuggestedAction[];
  trustFlagged: boolean;
  injectionPatterns: string[];
  safeMode: boolean;
  model: string;
  provider: string;
  tokensIn: number;
  tokensOut: number;
  costMicroUsd: number;
  latencyMs: number;
  spans: TraceSpan[];
  createdAt: string;
  error: string | null;
}
