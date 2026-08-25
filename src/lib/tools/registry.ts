import { z } from "zod";
import { getCustomer, getInventory, getOrderByNumber, listOrdersForCustomer } from "../repo";
import { searchPolicies } from "../retriever";
import type {
  CustomerTier,
  EvidenceRef,
  Order,
  ToolName,
  TraceSpan,
} from "../domain";
import { GuardError, assertApprovalInvocation, assertAutoRunAllowed } from "./guard";
import { buildCancelPreview, buildRefundPreview, type CancelPreviewResult, type RefundPreviewResult, type RefundReason } from "./eligibility";

export interface RegisteredTool {
  name: ToolName;
  kind: "read" | "write";
  risk: "low" | "medium" | "high";
  description: string;
  inputSchema: z.ZodTypeAny;
}

export const TOOL_DEFS: Record<ToolName, RegisteredTool> = {
  lookup_order: {
    name: "lookup_order",
    kind: "read",
    risk: "low",
    description: "Fetch order details, items, shipping status by order number",
    inputSchema: z.object({ orderNumber: z.string().min(3) }),
  },
  check_inventory: {
    name: "check_inventory",
    kind: "read",
    risk: "low",
    description: "Check stock availability and restock ETA for a SKU",
    inputSchema: z.object({ sku: z.string().min(2) }),
  },
  search_policy: {
    name: "search_policy",
    kind: "read",
    risk: "low",
    description: "Semantic search over internal policy documents",
    inputSchema: z.object({ query: z.string().min(3), k: z.number().int().min(1).max(8).optional() }),
  },
  refund_preview: {
    name: "refund_preview",
    kind: "write",
    risk: "high",
    description: "Compute refund terms for an order (approval-gated; never moves money)",
    inputSchema: z.object({
      orderNumber: z.string().min(3),
      reason: z.enum(["damaged_item", "wrong_item", "buyer_remorse", "duplicate_charge", "shipping_delay_compensation"]),
    }),
  },
  cancel_order_preview: {
    name: "cancel_order_preview",
    kind: "write",
    risk: "high",
    description: "Compute cancellation terms for an order (approval-gated; never mutates the order)",
    inputSchema: z.object({ orderNumber: z.string().min(3) }),
  },
};

export type ToolOutput = Record<string, unknown>;

function orderEvidence(order: Order): EvidenceRef {
  return {
    kind: "order",
    refId: order.orderNumber,
    label: `Order ${order.orderNumber} (${order.status})`,
    snippet:
      `status=${order.status}; total=${(order.totalCents / 100).toFixed(2)} ${order.currency}` +
      (order.estimatedDelivery ? `; ETA ${order.estimatedDelivery.slice(0, 10)}` : "") +
      (order.deliveredAt ? `; delivered ${order.deliveredAt.slice(0, 10)}` : ""),
    score: null,
  };
}

export async function runTool(
  name: ToolName,
  rawInput: unknown,
  ctx: { via: "agent_auto" | "human_approval"; actorId: string },
): Promise<{ output: ToolOutput; evidence: EvidenceRef[] }> {
  const def = TOOL_DEFS[name];
  if (!def) throw new Error(`Unknown tool '${name}'`);
  if (ctx.via === "agent_auto") assertAutoRunAllowed(name, def.kind);
  else assertApprovalInvocation(name, def.kind);

  const input = def.inputSchema.parse(rawInput);

  switch (name) {
    case "lookup_order": {
      const { orderNumber } = input as { orderNumber: string };
      const order = await getOrderByNumber(orderNumber);
      if (!order) {
        return { output: { found: false, orderNumber }, evidence: [] };
      }
      return {
        output: {
          found: true,
          order: summarizeOrder(order),
        },
        evidence: [orderEvidence(order)],
      };
    }
    case "check_inventory": {
      const { sku } = input as { sku: string };
      const inv = await getInventory(sku);
      if (!inv) return { output: { found: false, sku }, evidence: [] };
      return {
        output: {
          found: true,
          sku: inv.sku,
          productName: inv.productName,
          available: inv.available,
          warehouse: inv.warehouse,
          restockEta: inv.restockEta,
        },
        evidence: [
          {
            kind: "inventory",
            refId: inv.sku,
            label: `Inventory ${inv.sku}`,
            snippet: `${inv.available} units of ${inv.productName} available in ${inv.warehouse}${inv.restockEta ? `; restock ETA ${inv.restockEta}` : ""}`,
            score: null,
          },
        ],
      };
    }
    case "search_policy": {
      const { query, k } = input as { query: string; k?: number };
      const hits = await searchPolicies(query, k ?? 4);
      return {
        output: {
          via: hits[0]?.via ?? "js-fallback",
          results: hits.map((h) => ({
            code: h.policy.code,
            title: h.policy.title,
            doc: h.policy.doc,
            snippet: h.policy.body.slice(0, 400),
            tags: h.policy.tags,
            score: h.score,
          })),
        },
        evidence: hits.map((h) => ({
          kind: "policy" as const,
          refId: h.policy.code,
          label: `${h.policy.code} - ${h.policy.title}`,
          snippet: h.policy.body.slice(0, 400),
          score: h.score,
        })),
      };
    }
    case "refund_preview": {
      const { orderNumber, reason } = input as { orderNumber: string; reason: RefundReason };
      const order = await getOrderByNumber(orderNumber);
      if (!order) return { output: { found: false, orderNumber }, evidence: [] };
      const customer = await getCustomer(order.customerId);
      const preview = buildRefundPreview(
        order,
        (customer?.tier ?? "standard") as CustomerTier,
        reason,
        new Date(),
      );
      return {
        output: { found: true, preview },
        evidence: [
          orderEvidence(order),
          {
            kind: "policy",
            refId: "REF-101",
            label: "REF-101 - Refunds & returns window",
            snippet: "Refund window and eligibility rules.",
            score: null,
          },
        ],
      };
    }
    case "cancel_order_preview": {
      const { orderNumber } = input as { orderNumber: string };
      const order = await getOrderByNumber(orderNumber);
      if (!order) return { output: { found: false, orderNumber }, evidence: [] };
      const preview = buildCancelPreview(order);
      return {
        output: { found: true, preview },
        evidence: [orderEvidence(order)],
      };
    }
  }
}

export function summarizeOrder(order: Order): Record<string, unknown> {
  return {
    orderNumber: order.orderNumber,
    status: order.status,
    placedAt: order.placedAt,
    currency: order.currency,
    subtotalCents: order.subtotalCents,
    shippingCents: order.shippingCents,
    taxCents: order.taxCents,
    totalCents: order.totalCents,
    carrier: order.carrier,
    trackingCode: order.trackingCode,
    estimatedDelivery: order.estimatedDelivery,
    deliveredAt: order.deliveredAt,
    items: order.items.map((i) => ({
      sku: i.sku,
      name: i.name,
      qty: i.qty,
      unitPriceCents: i.unitPriceCents,
      finalSale: i.finalSale,
    })),
  };
}

export async function ordersMentionedIn(text: string): Promise<string[]> {
  const matches = text.match(/\bORD-\d{4,8}\b/g) ?? [];
  return [...new Set(matches.map((m) => m.toUpperCase()))];
}

export async function skusMentionedIn(text: string): Promise<string[]> {
  const matches = text.match(/\b[A-Z]{3}-\d{3,6}\b/g) ?? [];
  return [...new Set(matches.map((m) => m.toUpperCase()))];
}

export async function recentOrdersEvidence(customerId: string): Promise<Order[]> {
  return listOrdersForCustomer(customerId, 3);
}

export { GuardError };
export type { RefundPreviewResult, CancelPreviewResult };
