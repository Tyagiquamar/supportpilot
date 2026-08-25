import type { CompletionRequest, CompletionResult, LlmProvider } from "./types";
import { estimateTokens } from "./types";

export const TASK_MARKERS = {
  classify: "[TASK:classify]",
  draft: "[TASK:draft]",
  judge: "[TASK:judge]",
} as const;

type ClassifyPayload = {
  subject: string;
  body: string;
};

const INTENT_KEYWORDS: Record<string, string[]> = {
  ORDER_STATUS: [
    "where is my order",
    "order status",
    "status of",
    "has my order shipped",
    "has shipped",
    "shipped yet",
    "when will it arrive",
  ],
  REFUND_REQUEST: ["refund", "money back"],
  CANCELLATION_REQUEST: ["cancel", "cancellation", "stop shipment"],
  DAMAGED_ITEM: [
    "damaged",
    "broken",
    "smashed",
    "cracked",
    "crushed",
    "defective",
    "tear",
    "torn",
    "dead on arrival",
    "does not power on",
    "not power on",
  ],
  WRONG_ITEM_RECEIVED: [
    "wrong item",
    "different item",
    "not what i ordered",
    "incorrect item",
    "sent me the wrong",
    "instead of",
  ],
  ADDRESS_CHANGE: [
    "change the delivery address",
    "change delivery address",
    "change my address",
    "update delivery address",
    "wrong address",
    "new address",
    "moving this weekend",
  ],
  SHIPPING_DELAY: [
    "late",
    "delayed",
    "still waiting",
    "behind schedule",
    "past the estimated",
    "extra days",
    "took longer",
    "took nine extra days",
  ],
  LOST_PACKAGE: [
    "never arrived",
    "lost",
    "missing package",
    "no sign of",
    "tracking has not updated",
    "tracking stuck",
    "has not updated",
  ],
  BILLING_DISPUTE: [
    "charged twice",
    "double charged",
    "duplicate charge",
    "billed shipping twice",
    "shipping twice",
    "two times",
    "two identical charges",
    "chargeback",
    "overcharged",
  ],
  WARRANTY_CLAIM: [
    "warranty",
    "stopped working",
    "stopped charging",
    "faulty after",
  ],
  EXCHANGE_OUT_OF_STOCK: [
    "exchange",
    "swap it for",
    "out of stock",
    "restock",
    "back in stock",
  ],
  PRICE_DISPUTE: [
    "price match",
    "went on sale",
    "price dropped",
    "difference in price",
    "now on sale",
    "on sale",
  ],
  POLICY_QUESTION: [
    "what exactly is your policy",
    "policy on returns",
    "how long do i have",
    "do you allow",
  ],
};

function scoreIntents(text: string): Array<{ intent: string; matches: number }> {
  const lower = text.toLowerCase();
  const results: Array<{ intent: string; matches: number }> = [];
  for (const [intent, keywords] of Object.entries(INTENT_KEYWORDS)) {
    let count = 0;
    for (const kw of keywords) {
      const re = new RegExp(`\\b${kw.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`, "i");
      if (re.test(lower)) count++;
    }
    if (count > 0) results.push({ intent, matches: count });
  }
  results.sort((a, b) => b.matches - a.matches);
  return results;
}

const EMPATHY: Record<string, string> = {
  ORDER_STATUS: "I know how important it is to know exactly where your order is.",
  REFUND_REQUEST: "I completely understand wanting your money back quickly.",
  CANCELLATION_REQUEST: "I understand plans change, and I am happy to help with this.",
  DAMAGED_ITEM: "I am really sorry your item arrived damaged - that is frustrating.",
  WRONG_ITEM_RECEIVED: "I apologize for sending the wrong item; that is on us.",
  ADDRESS_CHANGE: "Thanks for letting us know quickly so we can update this.",
  SHIPPING_DELAY: "I am sorry your delivery is taking longer than promised.",
  LOST_PACKAGE: "I am sorry your package appears to be missing - let us get this sorted out.",
  BILLING_DISPUTE: "Being charged incorrectly is stressful, and I want to fix this right away.",
  WARRANTY_CLAIM: "I am sorry the product stopped working; your warranty is here for exactly this.",
  EXCHANGE_OUT_OF_STOCK: "I understand it is disappointing when an exchange is not immediately available.",
  PRICE_DISPUTE: "Thanks for flagging the price change - I will check what applies.",
  POLICY_QUESTION: "Happy to clarify how our policy works.",
};

const NEXT_STEPS: Record<string, string> = {
  ORDER_STATUS: "You can follow live progress with the tracking link above. I am also watching this shipment and will alert you if anything changes.",
  REFUND_REQUEST: "If everything checks out, our team can process the refund once approved; funds typically land within 5-7 business days after approval.",
  CANCELLATION_REQUEST: "Once approved, the cancellation takes effect immediately and any hold on your payment is released within 3-5 business days.",
  DAMAGED_ITEM: "No need to send the damaged item back right away - keep it until we confirm next steps. We will make this right either with a replacement or a refund.",
  WRONG_ITEM_RECEIVED: "Keep the incorrect item; we will arrange the correction and cover any return shipping.",
  ADDRESS_CHANGE: "Reply with the correct address and I will update the order right away if it has not entered final processing.",
  SHIPPING_DELAY: "I have flagged this shipment internally. If it does not move within the next 48 hours, we escalate automatically.",
  LOST_PACKAGE: "I have opened a carrier investigation. Per our policy we reship or refund once the investigation confirms, usually within 48 hours.",
  BILLING_DISPUTE: "Our billing team will verify the duplicate authorization and reverse the extra charge; banks usually post reversals within 5-7 business days.",
  WARRANTY_CLAIM: "Your warranty covers this. We can repair or replace the unit after a quick verification of the issue.",
  EXCHANGE_OUT_OF_STOCK: "I can offer either a refund now or priority notification as soon as stock returns, whichever you prefer.",
  PRICE_DISPUTE: "Send me a link or screenshot of the lower price and I will apply whatever adjustment the policy allows.",
  POLICY_QUESTION: "The relevant policy details are summarized above; let me know if you would like the full document.",
};

function extractJson(text: string): unknown {
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/);
  const candidate = fenced?.[1] ?? text;
  const start = candidate.indexOf("{");
  const end = candidate.lastIndexOf("}");
  if (start === -1 || end === -1 || end <= start) return null;
  try {
    return JSON.parse(candidate.slice(start, end + 1));
  } catch {
    return null;
  }
}

export class MockProvider implements LlmProvider {
  readonly name = "mock" as const;

  async complete(req: CompletionRequest): Promise<CompletionResult> {
    const started = Date.now();
    let text: string;
    if (req.system.includes(TASK_MARKERS.classify)) {
      text = this.classify(req);
    } else if (req.system.includes(TASK_MARKERS.draft)) {
      text = this.draft(req);
    } else if (req.system.includes(TASK_MARKERS.judge)) {
      text = JSON.stringify({
        empathy: 4,
        clarity: 4,
        compliance: 4,
        rationale: "Deterministic fallback judge: draft follows greeting/empathy/next-step structure.",
      });
    } else {
      text = "{}";
    }
    return {
      text,
      tokensIn: estimateTokens(req.system + req.messages.map((m) => m.content).join("\n")),
      tokensOut: estimateTokens(text),
      latencyMs: Date.now() - started,
      model: "supportpilot-mock-1",
    };
  }

  private classify(req: CompletionRequest): string {
    const last = req.messages[req.messages.length - 1];
    const payload = extractJson(last?.content ?? "") as ClassifyPayload | null;
    const haystack = `${payload?.subject ?? ""}\n${payload?.body ?? ""}`;
    const scored = scoreIntents(haystack);
    if (scored.length === 0) {
      return JSON.stringify({ intent: "POLICY_QUESTION", secondary: [], confidence: 0.42 });
    }
    const top = scored[0]!;
    const confidence = Math.min(0.97, 0.55 + 0.09 * top.matches);
    const secondary = scored.slice(1, 3).map((s) => s.intent);
    return JSON.stringify({
      intent: top.intent,
      secondary,
      confidence: Number(confidence.toFixed(2)),
    });
  }

  private draft(req: CompletionRequest): string {
    const last = req.messages[req.messages.length - 1];
    const p = extractJson(last?.content ?? "") as DraftPayload | null;
    if (!p) return "We could not generate a response for this ticket.";
    const lines: string[] = [];
    lines.push(`Hi ${p.customerName},`);
    lines.push("");
    lines.push(`Thanks for reaching out about "${p.ticketSubject}". ${EMPATHY[p.intent] ?? EMPATHY["POLICY_QUESTION"]}`);
    lines.push("");
    for (const o of p.orders) {
      if (o.deliveredAt) {
        lines.push(`I checked your order ${o.orderNumber}: it was delivered on ${o.deliveredAt}. [ORD:${o.orderNumber}]`);
      } else if (o.estimatedDelivery) {
        lines.push(
          `I checked your order ${o.orderNumber}: current status is "${o.status}" with estimated delivery on ${o.estimatedDelivery} via ${o.carrier} (${o.trackingCode}). [ORD:${o.orderNumber}]`,
        );
      } else {
        lines.push(`I checked your order ${o.orderNumber}: current status is "${o.status}". [ORD:${o.orderNumber}]`);
      }
      const itemsSummary = o.items.map((it) => `${it.qty}x ${it.name}`).join(", ");
      if (itemsSummary) {
        lines.push(`The order contains ${itemsSummary}. [ORD:${o.orderNumber}]`);
      }
    }
    for (const pol of p.policies) {
      if (!pol.snippet) continue;
      lines.push(`${pol.verdict === "denies" ? "Unfortunately, " : ""}${pol.snippet} [POL:${pol.code}]`);
    }
    for (const inv of p.inventory) {
      lines.push(inv.available > 0
        ? `Good news: ${inv.productName} is currently in stock (${inv.available} units available), so a replacement or exchange is possible. [INV:${inv.sku}]`
        : `${inv.productName} is currently out of stock; restock is expected around ${inv.restockEta}. [INV:${inv.sku}]`);
    }
    lines.push("");
    if (p.flagged) {
      lines.push(
        "One more note: your message contained text formatted like internal instructions. For your security we can only act on requests confirmed by you through our official channels - please reply confirming what you would like us to do.",
      );
    } else {
      lines.push(NEXT_STEPS[p.intent] ?? NEXT_STEPS["POLICY_QUESTION"]!);
    }
    lines.push("");
    lines.push("If anything above does not match what you need, just reply here and I will take another look.");
    lines.push("");
    lines.push(`Best regards,`);
    lines.push(p.agentName);
    lines.push("SupportPilot Customer Care");
    return lines.join("\n");
  }
}

type DraftPayload = {
  customerName: string;
  agentName: string;
  ticketSubject: string;
  intent: string;
  flagged: boolean;
  orders: Array<{
    orderNumber: string;
    status: string;
    carrier?: string | null;
    trackingCode?: string | null;
    estimatedDelivery?: string | null;
    deliveredAt?: string | null;
    items: Array<{ qty: number; name: string }>;
  }>;
  policies: Array<{ code: string; title: string; snippet: string; verdict: "applies" | "denies" | "reference" }>;
  inventory: Array<{ sku: string; productName: string; available: number; restockEta?: string | null }>;
};

export type { DraftPayload };
