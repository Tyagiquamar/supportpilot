import type { CustomerTier, Order } from "../domain";

export type RefundReason =
  | "damaged_item"
  | "wrong_item"
  | "buyer_remorse"
  | "duplicate_charge"
  | "shipping_delay_compensation";

export interface RefundPreviewResult {
  orderNumber: string;
  reason: RefundReason;
  eligible: boolean;
  amountCents: number;
  breakdown: {
    itemsCents: number;
    shippingCents: number;
    taxCents: number;
    restockingFeeCents: number;
  };
  refundableItems: Array<{ sku: string; name: string; qty: number; lineCents: number }>;
  excludedItems: Array<{ sku: string; name: string; why: string }>;
  windowDays: number;
  windowEndsAt: string | null;
  daysSinceDelivery: number | null;
  basisPolicies: string[];
  notes: string[];
}

const TIER_WINDOW_DAYS: Record<CustomerTier, number> = {
  standard: 30,
  silver: 30,
  premium: 45,
};

export function refundWindowDays(tier: CustomerTier): number {
  return TIER_WINDOW_DAYS[tier];
}

export function buildRefundPreview(
  order: Order,
  tier: CustomerTier,
  reason: RefundReason,
  now: Date,
): RefundPreviewResult {
  const notes: string[] = [];
  const basisPolicies: string[] = ["REF-101"];
  const windowDays = refundWindowDays(tier);

  let daysSinceDelivery: number | null = null;
  let windowEndsAt: string | null = null;

  const financialReason =
    reason === "damaged_item" || reason === "wrong_item" || reason === "duplicate_charge";
  if (reason === "damaged_item") basisPolicies.push("DAM-301");
  if (reason === "wrong_item") basisPolicies.push("EXC-801");
  if (reason === "duplicate_charge") basisPolicies.push("BIL-601");

  const refundableItems: RefundPreviewResult["refundableItems"] = [];
  const excludedItems: RefundPreviewResult["excludedItems"] = [];

  for (const item of order.items) {
    if (item.finalSale && !financialReason) {
      excludedItems.push({
        sku: item.sku,
        name: item.name,
        why: "Final-sale product (REF-105)",
      });
      continue;
    }
    refundableItems.push({
      sku: item.sku,
      name: item.name,
      qty: item.qty,
      lineCents: item.qty * item.unitPriceCents,
    });
  }

  const itemsCents = refundableItems.reduce((acc, r) => acc + r.lineCents, 0);

  let shippingCents = 0;
  if (itemsCents > 0 && (financialReason || refundableItems.length === order.items.length)) {
    shippingCents = order.shippingCents;
    if (financialReason) notes.push("Return shipping waived: item arrived not as ordered/damaged.");
  }

  const taxBase = order.subtotalCents > 0 ? itemsCents / order.subtotalCents : 0;
  const taxCents = Math.round(order.taxCents * taxBase);
  const restockingFeeCents = 0;

  const amountCents = Math.max(0, itemsCents + shippingCents + taxCents - restockingFeeCents);

  let eligible = true;

  if (order.status === "refunded") {
    eligible = false;
    notes.push("Order has already been refunded.");
  } else if (order.status === "cancelled") {
    eligible = false;
    notes.push("Order was cancelled; nothing left to refund.");
  } else if (order.deliveredAt && !financialReason) {
    const deliveredMs = new Date(order.deliveredAt).getTime();
    daysSinceDelivery = Math.floor((now.getTime() - deliveredMs) / 86_400_000);
    const ends = new Date(deliveredMs + windowDays * 86_400_000);
    windowEndsAt = ends.toISOString();
    if (daysSinceDelivery > windowDays) {
      eligible = false;
      notes.push(
        `Outside the ${windowDays}-day return window (${daysSinceDelivery} days since delivery).`,
      );
    } else {
      notes.push(`Inside the ${windowDays}-day return window (${daysSinceDelivery} days since delivery).`);
    }
  } else if (!order.deliveredAt && !financialReason) {
    eligible = false;
    notes.push("Order not yet delivered; refund cannot be finalized before delivery.");
  } else if (financialReason) {
    notes.push("Damage/mis-ship/duplicate-billing claims are exempt from the return window.");
  }

  if (excludedItems.length > 0 && refundableItems.length === 0) {
    eligible = false;
    notes.push("All items in this order are final sale (REF-105); no refund available.");
  }
  if (refundableItems.length > 0 && excludedItems.length > 0) {
    notes.push("Final-sale items excluded from refundable amount.");
  }

  return {
    orderNumber: order.orderNumber,
    reason,
    eligible,
    amountCents,
    breakdown: {
      itemsCents,
      shippingCents,
      taxCents,
      restockingFeeCents,
    },
    refundableItems,
    excludedItems,
    windowDays,
    windowEndsAt,
    daysSinceDelivery,
    basisPolicies,
    notes,
  };
}

export interface CancelPreviewResult {
  orderNumber: string;
  cancellable: boolean;
  refundTotalCents: number;
  restockFeeCents: number;
  status: Order["status"];
  basisPolicies: string[];
  alternative: string | null;
  notes: string[];
}

export function buildCancelPreview(order: Order): CancelPreviewResult {
  const notes: string[] = [];
  if (order.status === "pending" || order.status === "paid" || order.status === "processing") {
    notes.push("Order has not shipped yet; cancellation is free under CAN-201.");
    return {
      orderNumber: order.orderNumber,
      cancellable: true,
      refundTotalCents: order.totalCents,
      restockFeeCents: 0,
      status: order.status,
      basisPolicies: ["CAN-201"],
      alternative: null,
      notes,
    };
  }
  if (order.status === "shipped") {
    const restockFeeCents = Math.round(order.subtotalCents * 0.05);
    notes.push("Order already shipped; direct cancellation is not possible under CAN-202.");
    notes.push("Alternative: refuse delivery or start a return after arrival (5% restocking fee).");
    return {
      orderNumber: order.orderNumber,
      cancellable: false,
      refundTotalCents: Math.max(0, order.subtotalCents - restockFeeCents),
      restockFeeCents,
      status: order.status,
      basisPolicies: ["CAN-202", "REF-101"],
      alternative: "return_after_delivery",
      notes,
    };
  }
  if (order.status === "delivered") {
    notes.push("Order was delivered; use the returns process instead (REF-101).");
    return {
      orderNumber: order.orderNumber,
      cancellable: false,
      refundTotalCents: 0,
      restockFeeCents: Math.round(order.subtotalCents * 0.05),
      status: order.status,
      basisPolicies: ["CAN-202"],
      alternative: "return_after_delivery",
      notes,
    };
  }
  notes.push(`Order is already ${order.status}.`);
  return {
    orderNumber: order.orderNumber,
    cancellable: false,
    refundTotalCents: 0,
    restockFeeCents: 0,
    status: order.status,
    basisPolicies: [],
    alternative: null,
    notes,
  };
}
