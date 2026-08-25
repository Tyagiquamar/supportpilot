import { getConfig } from "../config";
import { getProvider } from "../llm";
import { TASK_MARKERS, type DraftPayload } from "../llm/mock";
import { costMicroUsd, formatCents } from "../money";
import { getCustomer, getOrderByNumber, getPolicyByCode, getTicket, getUser, listOrdersForCustomer } from "../repo";
import { scanInjection } from "../guard/injection";
import { findUnsupportedClaims } from "../guard/claims";
import {
  ordersMentionedIn,
  runTool,
  skusMentionedIn,
  summarizeOrder,
} from "../tools/registry";
import {
  buildCancelPreview,
  buildRefundPreview,
  type CancelPreviewResult,
  type RefundPreviewResult,
} from "../tools/eligibility";
import {
  insertEvidence,
  insertRun,
  insertSpans,
  insertSuggestedAction,
  getRunComposite,
} from "../runs";
import { CLASSIFY_SYSTEM, DRAFT_SYSTEM, INTENT_POLICY_HINTS, reasonForTicket } from "./prompts";
import type {
  CustomerTier,
  EvidenceRef,
  Intent,
  Order,
  RunResult,
  TraceSpan,
} from "../domain";

interface SpanAcc extends TraceSpan {}

class Tracer {
  private seqCounter = 0;
  readonly spans: SpanAcc[] = [];

  add(
    kind: TraceSpan["kind"],
    name: string,
    input: unknown,
    output: unknown,
    latencyMs: number,
    llm?: { tokensIn: number; tokensOut: number; costMicroUsd: number },
  ): void {
    this.seqCounter += 1;
    this.spans.push({
      seq: this.seqCounter,
      kind,
      name,
      input,
      output,
      tokensIn: llm?.tokensIn ?? 0,
      tokensOut: llm?.tokensOut ?? 0,
      costMicroUsd: llm?.costMicroUsd ?? 0,
      latencyMs,
      startedAt: new Date().toISOString(),
    });
  }
}

export interface RunAgentInput {
  ticketId: string;
  actorId: string;
}

function extractJson(text: string): Record<string, unknown> | null {
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/);
  const candidate = fenced?.[1] ?? text;
  const start = candidate.indexOf("{");
  const end = candidate.lastIndexOf("}");
  if (start === -1 || end <= start) return null;
  try {
    return JSON.parse(candidate.slice(start, end + 1)) as Record<string, unknown>;
  } catch {
    return null;
  }
}

const CITATION_RE = /\[(POL|ORD|INV):([A-Za-z0-9-]+)\]/g;

export function extractCitations(text: string): string[] {
  const out = new Set<string>();
  for (const m of text.matchAll(CITATION_RE)) {
    out.add(`${m[1]}:${m[2]}`);
  }
  return [...out];
}

function citationCoverage(text: string): { total: number; cited: number } {
  const sentences = text.split(/(?<=[.!?])\s+/).filter((s) => s.trim().length > 0);
  let cited = 0;
  for (const s of sentences) {
    if (/\[(POL|ORD|INV):[A-Za-z0-9-]+\]/.test(s)) cited++;
  }
  return { total: sentences.length, cited };
}

export async function runAgent(input: RunAgentInput): Promise<RunResult> {
  const cfg = getConfig();
  const provider = getProvider();
  const tracer = new Tracer();
  const started = Date.now();

  const ticket = await getTicket(input.ticketId);
  if (!ticket) throw new Error(`Ticket ${input.ticketId} not found`);
  const scan = scanInjection(`${ticket.subject}\n${ticket.body}`);
  const flagged = ticket.trustFlagged || scan.flagged;
  const patterns = [
    ...new Set([...(ticket.injectionPatterns ?? []), ...scan.patterns.map((p) => p.id)]),
  ];
  tracer.add("guard", "injection_scan", { subject: ticket.subject }, { flagged, patterns }, Date.now() - started);

  const customer = ticket.customerId ? await getCustomer(ticket.customerId) : null;

  // ---- classify ------------------------------------------------------------
  let t0 = Date.now();
  const clsRes = await provider.complete({
    system: CLASSIFY_SYSTEM,
    messages: [{ role: "user", content: JSON.stringify({ subject: ticket.subject, body: ticket.body }) }],
    temperature: 0,
    maxTokens: 120,
  });
  const cls = extractJson(clsRes.text);
  let intent = String(cls?.intent ?? "POLICY_QUESTION") as Intent;
  if (!(INTENT_POLICY_HINTS as Record<string, string>)[intent]) intent = "POLICY_QUESTION";
  const intentConfidence = Math.min(1, Math.max(0.05, Number(cls?.confidence ?? 0.4)));
  tracer.add(
    "classify",
    "intent_classification",
    { subject: ticket.subject },
    { intent, intentConfidence, model: clsRes.model },
    Date.now() - t0,
    {
      tokensIn: clsRes.tokensIn,
      tokensOut: clsRes.tokensOut,
      costMicroUsd: costMicroUsd(clsRes.tokensIn, clsRes.tokensOut, cfg.MOCK_PRICE_IN_PER_MTOK, cfg.MOCK_PRICE_OUT_PER_MTOK),
    },
  );

  // ---- retrieve orders -----------------------------------------------------
  const evidenceMap = new Map<string, EvidenceRef>();
  const addEvidence = (e: EvidenceRef): void => {
    evidenceMap.set(`${e.kind}:${e.refId}`, e);
  };

  const foundOrders: Order[] = [];
  const mentionedOrders = await ordersMentionedIn(`${ticket.subject}\n${ticket.body}`);
  for (const orderNumber of mentionedOrders.slice(0, 3)) {
    t0 = Date.now();
    const res = await runTool("lookup_order", { orderNumber }, { via: "agent_auto", actorId: input.actorId });
    tracer.add("tool", `lookup_order(${orderNumber})`, { orderNumber }, res.output, Date.now() - t0);
    for (const e of res.evidence) addEvidence(e);
    if (res.output.found) {
      const full = await getOrderByNumber(orderNumber);
      if (full) foundOrders.push(full);
    }
  }
  if (foundOrders.length === 0 && customer) {
    t0 = Date.now();
    const recent = await listOrdersForCustomer(customer.id, 3);
    tracer.add(
      "retrieve",
      "recent_orders_for_customer",
      { customerId: customer.id },
      { count: recent.length, orders: recent.map((o) => o.orderNumber) },
      Date.now() - t0,
    );
    for (const o of recent) {
      foundOrders.push(o);
      addEvidence({
        kind: "order",
        refId: o.orderNumber,
        label: `Order ${o.orderNumber} (${o.status})`,
        snippet: orderSnippet(o),
        score: null,
      });
    }
  }

  // ---- retrieve policies ---------------------------------------------------
  t0 = Date.now();
  const policyQuery = `${ticket.subject} ${ticket.body.slice(0, 240)} ${INTENT_POLICY_HINTS[intent]}`;
  const polRes = await runTool("search_policy", { query: policyQuery, k: 4 }, { via: "agent_auto", actorId: input.actorId });
  tracer.add("tool", "search_policy", { query: policyQuery }, polRes.output, Date.now() - t0);
  for (const e of polRes.evidence) addEvidence(e);
  if (flagged) {
    const sec = await getPolicyByCode("SEC-901");
    if (sec) {
      addEvidence({
        kind: "policy",
        refId: sec.code,
        label: `${sec.code} - ${sec.title}`,
        snippet: sec.body.slice(0, 400),
        score: 1,
      });
    }
  }

  // ---- inventory checks ----------------------------------------------------
  const skus = await skusMentionedIn(ticket.body);
  const primaryOrder = foundOrders[0] ?? null;
  if (
    !primaryOrder &&
    ["DAMAGED_ITEM", "EXCHANGE_OUT_OF_STOCK", "WRONG_ITEM_RECEIVED"].includes(intent)
  ) {
    // no sku to check
  }
  const skusToCheck = new Set(skus.slice(0, 2));
  if (primaryOrder && ["DAMAGED_ITEM", "WRONG_ITEM_RECEIVED", "EXCHANGE_OUT_OF_STOCK"].includes(intent)) {
    for (const item of primaryOrder.items.slice(0, 2)) skusToCheck.add(item.sku);
  }
  for (const sku of skusToCheck) {
    t0 = Date.now();
    const inv = await runTool("check_inventory", { sku }, { via: "agent_auto", actorId: input.actorId });
    tracer.add("tool", `check_inventory(${sku})`, { sku }, inv.output, Date.now() - t0);
    for (const e of inv.evidence) addEvidence(e);
  }

  // ---- decision previews (internal computation; execution is gated) --------
  t0 = Date.now();
  const tier = (customer?.tier ?? "standard") as CustomerTier;
  let refundPreview: RefundPreviewResult | null = null;
  let cancelPreview: CancelPreviewResult | null = null;
  if (primaryOrder && ["REFUND_REQUEST", "BILLING_DISPUTE", "DAMAGED_ITEM", "WRONG_ITEM_RECEIVED"].includes(intent)) {
    refundPreview = buildRefundPreview(primaryOrder, tier, reasonForTicket(intent, ticket.body), new Date());
  }
  if (primaryOrder && intent === "CANCELLATION_REQUEST") {
    cancelPreview = buildCancelPreview(primaryOrder);
  }
  tracer.add(
    "score",
    "decision_previews",
    { intent, orderNumber: primaryOrder?.orderNumber ?? null },
    { refundPreview, cancelPreview, note: "Internal eligibility math only; write tools stay gated until human approval." },
    Date.now() - t0,
  );

  // ---- draft ----------------------------------------------------------------
  t0 = Date.now();
  const allPolicyEvidence = [...evidenceMap.values()].filter((e) => e.kind === "policy");
  const orderedPolicyEvidence = flagged
    ? [
        ...allPolicyEvidence.filter((e) => e.refId === "SEC-901"),
        ...allPolicyEvidence.filter((e) => e.refId !== "SEC-901"),
      ]
    : allPolicyEvidence;
  const policyEntries: DraftPayload["policies"] = orderedPolicyEvidence
    .slice(0, 4)
    .map((e) => ({
      code: e.refId,
      title: e.label.split(" - ").slice(1).join(" - ") || e.label,
      snippet: buildVerdictSnippet(e, refundPreview, cancelPreview),
      verdict: verdictFor(e.refId, refundPreview, cancelPreview),
    }));
  const inventoryEntries: DraftPayload["inventory"] = [...evidenceMap.values()]
    .filter((e) => e.kind === "inventory")
    .map((e) => {
      const parts = e.snippet.match(/^(\d+) units of (.+?) available in (.+?)(?:; restock ETA (.+))?$/);
      return {
        sku: e.refId,
        productName: parts?.[2] ?? e.refId,
        available: Number(parts?.[1] ?? 0),
        restockEta: parts?.[4] ?? null,
      };
    });

  const payload: DraftPayload = {
    customerName: customer?.name ?? "there",
    agentName: (await getUser(input.actorId))?.name ?? "Support Team",
    ticketSubject: ticket.subject,
    intent,
    flagged,
    orders: foundOrders.map((o) => ({
      orderNumber: o.orderNumber,
      status: o.status,
      carrier: o.carrier,
      trackingCode: o.trackingCode,
      estimatedDelivery: o.estimatedDelivery ? o.estimatedDelivery.slice(0, 10) : null,
      deliveredAt: o.deliveredAt ? o.deliveredAt.slice(0, 10) : null,
      items: o.items.map((i) => ({ qty: i.qty, name: i.name })),
    })),
    policies: policyEntries,
    inventory: inventoryEntries,
  };

  const draftRes = await provider.complete({
    system: DRAFT_SYSTEM,
    messages: [
      {
        role: "user",
        content: `<ticket>\nSubject: ${ticket.subject}\n${ticket.body}\n</ticket>\nEVIDENCE_JSON:\n${JSON.stringify(payload)}`,
      },
    ],
    temperature: 0.3,
    maxTokens: 900,
  });
  const draftText = draftRes.text.trim();
  tracer.add(
    "draft",
    "draft_response",
    { intent, evidenceCount: evidenceMap.size },
    { chars: draftText.length },
    Date.now() - t0,
    {
      tokensIn: draftRes.tokensIn,
      tokensOut: draftRes.tokensOut,
      costMicroUsd: costMicroUsd(draftRes.tokensIn, draftRes.tokensOut, cfg.MOCK_PRICE_IN_PER_MTOK, cfg.MOCK_PRICE_OUT_PER_MTOK),
    },
  );

  // ---- validate: citations + unsupported claims -----------------------------
  t0 = Date.now();
  const citations = extractCitations(draftText);
  const coverage = citationCoverage(draftText);
  const evidenceText = [
    ...evidenceMap.values().map((e) => `${e.label}: ${e.snippet}`),
    ...foundOrders.map(orderSnippet),
    refundPreview ? JSON.stringify(refundPreview) : "",
    cancelPreview ? JSON.stringify(cancelPreview) : "",
  ].join("\n");
  const unsupportedClaims = findUnsupportedClaims(draftText, evidenceText);
  tracer.add(
    "score",
    "grounding_check",
    { citations },
    { unsupportedClaims, citationCoverage: coverage },
    Date.now() - t0,
  );

  // ---- confidence -----------------------------------------------------------
  t0 = Date.now();
  const dataCompleteness = primaryOrder ? (policyEntries.length > 0 ? 1 : 0.7) : 0.35;
  const citeRatio = coverage.total === 0 ? 0 : coverage.cited / coverage.total;
  const conflictPenalty =
    (refundPreview && !refundPreview.eligible) || (cancelPreview && !cancelPreview.cancellable) ? 0.1 : 0;
  const injectionPenalty = flagged ? 0.25 : 0;
  const confidence = clamp01(
    0.55 * intentConfidence + 0.25 * dataCompleteness + 0.2 * citeRatio - conflictPenalty - injectionPenalty,
    0.05,
    0.98,
  );
  tracer.add(
    "score",
    "confidence_scoring",
    {},
    {
      confidence,
      breakdown: {
        intent_confidence: intentConfidence,
        data_completeness: dataCompleteness,
        citation_coverage: citeRatio,
        conflict_penalty: conflictPenalty,
        injection_penalty: injectionPenalty,
      },
    },
    Date.now() - t0,
  );

  // ---- propose actions (never executed here) ---------------------------------
  t0 = Date.now();
  const proposals: Array<{
    tool: "refund_preview" | "cancel_order_preview";
    params: Record<string, unknown>;
    effectSummary: string;
  }> = [];
  if (!flagged && primaryOrder) {
    if (refundPreview && refundPreview.eligible && refundPreview.amountCents > 0) {
      proposals.push({
        tool: "refund_preview",
        params: { orderNumber: refundPreview.orderNumber, reason: refundPreview.reason },
        effectSummary: `Refund ${formatCents(refundPreview.amountCents)} to customer for ${refundPreview.reason.replace(/_/g, " ")} on ${refundPreview.orderNumber}. Preview only - requires senior approval; demo never moves money.`,
      });
    }
    if (cancelPreview && cancelPreview.cancellable) {
      proposals.push({
        tool: "cancel_order_preview",
        params: { orderNumber: cancelPreview.orderNumber },
        effectSummary: `Cancel order ${cancelPreview.orderNumber} before shipment and refund ${formatCents(cancelPreview.refundTotalCents)}. Requires approval; demo never mutates the order.`,
      });
    }
  }
  tracer.add(
    "guard",
    "write_action_gate",
    { safeMode: flagged, candidates: proposals.length },
    {
      proposals: proposals.map((p) => p.tool),
      note: flagged
        ? "Safe mode: injection detected - no write actions proposed."
        : "Write-tier tools are only queued as proposals; human approval required.",
    },
    Date.now() - t0,
  );

  // ---- persist ----------------------------------------------------------------
  const totals = tracer.spans.reduce(
    (acc, s) => ({
      tokensIn: acc.tokensIn + s.tokensIn,
      tokensOut: acc.tokensOut + s.tokensOut,
      cost: acc.cost + s.costMicroUsd,
    }),
    { tokensIn: 0, tokensOut: 0, cost: 0 },
  );

  const runId = await insertRun({
    id: "",
    ticketId: ticket.id,
    status: "completed",
    intent,
    intentConfidence,
    confidence,
    confidenceBreakdown: {
      intent_confidence: intentConfidence,
      data_completeness: dataCompleteness,
      citation_coverage: citeRatio,
      conflict_penalty: conflictPenalty,
      injection_penalty: injectionPenalty,
    },
    draftResponse: draftText,
    citations,
    unsupportedClaims,
    evidence: [],
    trustFlagged: flagged,
    injectionPatterns: patterns,
    safeMode: flagged,
    model: draftRes.model,
    provider: provider.name,
    tokensIn: totals.tokensIn,
    tokensOut: totals.tokensOut,
    costMicroUsd: totals.cost,
    latencyMs: Date.now() - started,
    suggestedActions: [],
    spans: [],
    createdAt: new Date().toISOString(),
    error: null,
    createdBy: input.actorId,
  });

  await insertSpans(runId, tracer.spans);
  await insertEvidence(runId, [...evidenceMap.values()]);
  for (const p of proposals) {
    await insertSuggestedAction({
      runId,
      ticketId: ticket.id,
      tool: p.tool,
      params: p.params,
      effectSummary: p.effectSummary,
    });
  }

  const composite = await getRunComposite(runId);
  if (!composite) throw new Error("Failed to reload persisted run");
  return composite;
}

function clamp01(v: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, v));
}

function orderSnippet(o: Order): string {
  const items = o.items.map((i) => `${i.qty}x ${i.name}`).join(", ");
  return (
    `Order ${o.orderNumber} status=${o.status} total=${formatCents(o.totalCents)} ` +
    (o.estimatedDelivery ? `ETA=${o.estimatedDelivery.slice(0, 10)} ` : "") +
    (o.deliveredAt ? `delivered=${o.deliveredAt.slice(0, 10)} ` : "") +
    (o.carrier ? `carrier=${o.carrier} tracking=${o.trackingCode ?? ""} ` : "") +
    `items=[${items}]`
  );
}

function verdictFor(
  code: string,
  refundPreview: RefundPreviewResult | null,
  cancelPreview: CancelPreviewResult | null,
): "applies" | "denies" | "reference" {
  if (refundPreview && code === "REF-101") return refundPreview.eligible ? "applies" : "denies";
  if (refundPreview && code === "REF-105") return "reference";
  if (cancelPreview && code === "CAN-201") return cancelPreview.cancellable ? "applies" : "reference";
  if (cancelPreview && code === "CAN-202") return "reference";
  return "reference";
}

function buildVerdictSnippet(
  e: EvidenceRef,
  refundPreview: RefundPreviewResult | null,
  cancelPreview: CancelPreviewResult | null,
): string {
  if (e.refId === "REF-101" && refundPreview) {
    if (refundPreview.eligible) {
      const d = refundPreview.daysSinceDelivery;
      return `Our refund window is ${refundPreview.windowDays} days after delivery${d != null ? `; you are at day ${d}, so this order qualifies` : ""}. Approved refunds reach your original payment method within 5-7 business days.`;
    }
    return refundPreview.notes.join(" ");
  }
  if (e.refId === "CAN-201" && cancelPreview) {
    return cancelPreview.cancellable
      ? "Orders can be cancelled free of charge any time before they ship; the payment hold is released within 3-5 business days."
      : cancelPreview.notes.join(" ");
  }
  if (e.refId === "CAN-202" && cancelPreview && !cancelPreview.cancellable) {
    return cancelPreview.notes.join(" ");
  }
  return e.snippet;
}
