import { query, queryOne } from "./db";
import { isDemoMode } from "./demo";
import {
  demoGetCustomer,
  demoGetTicket,
  demoGetTicketByRef,
  demoGetUser,
  demoListOrdersForCustomer,
  demoListPolicies,
  demoListTickets,
  demoListUsers,
} from "./demo/store";
import type {
  Customer,
  InventoryInfo,
  Order,
  OrderItem,
  PolicyChunk,
  Product,
  Ticket,
  TicketStatus,
  User,
} from "./domain";

interface TicketRow extends Record<string, unknown> {
  id: string;
  ref: string;
  customer_id: string;
  subject: string;
  body: string;
  channel: string;
  status: string;
  priority: string;
  trust_flagged: boolean;
  injection_patterns: string[] | null;
  created_at: Date;
}

function mapTicket(r: TicketRow): Ticket {
  return {
    id: r.id,
    ref: r.ref,
    customerId: r.customer_id,
    subject: r.subject,
    body: r.body,
    channel: (r.channel as Ticket["channel"]) ?? "email",
    status: r.status as TicketStatus,
    priority: r.priority as Ticket["priority"],
    trustFlagged: Boolean(r.trust_flagged),
    injectionPatterns: r.injection_patterns ?? [],
    createdAt: new Date(r.created_at).toISOString(),
  };
}

export async function getTicket(id: string): Promise<Ticket | null> {
  if (isDemoMode()) return demoGetTicket(id);
  const r = await queryOne<TicketRow>(`SELECT * FROM tickets WHERE id = $1`, [id]);
  return r ? mapTicket(r) : null;
}

export async function getTicketByRef(ref: string): Promise<Ticket | null> {
  if (isDemoMode()) return demoGetTicketByRef(ref);
  const r = await queryOne<TicketRow>(`SELECT * FROM tickets WHERE ref = $1`, [ref]);
  return r ? mapTicket(r) : null;
}

export interface TicketListItem extends Ticket {
  customerName: string | null;
}

export async function listTickets(opts: {
  status?: TicketStatus;
  limit?: number;
  cursor?: string | null;
}): Promise<{ items: TicketListItem[]; nextCursor: string | null }> {
  if (isDemoMode()) {
    const { items } = demoListTickets(opts);
    const filtered = opts.status ? items.filter((t) => t.status === opts.status) : items;
    return { items: filtered as TicketListItem[], nextCursor: null };
  }
  const limit = Math.min(opts.limit ?? 25, 100);
  let cursorTs: string | null = null;
  let cursorId: string | null = null;
  if (opts.cursor) {
    try {
      const decoded = Buffer.from(opts.cursor, "base64url").toString("utf8");
      const [ts, id] = decoded.split("|");
      if (ts && id) {
        cursorTs = ts;
        cursorId = id;
      }
    } catch {
      cursorTs = null;
      cursorId = null;
    }
  }
  const rows = await query<TicketRow & { customer_name: string | null }>(
    `
    SELECT t.*, c.name AS customer_name
    FROM tickets t LEFT JOIN customers c ON c.id = t.customer_id
    WHERE ($1::text IS NULL OR t.status = $1)
      AND ($2::timestamptz IS NULL OR (t.created_at, t.id) < ($2::timestamptz, $3::uuid))
    ORDER BY t.created_at DESC, t.id DESC
    LIMIT $4
    `,
    [opts.status ?? null, cursorTs, cursorId, limit + 1],
  );
  const hasMore = rows.length > limit;
  const page = hasMore ? rows.slice(0, limit) : rows;
  const items = page.map((r) => ({
    ...mapTicket(r),
    customerName: r.customer_name,
  }));
  let nextCursor: string | null = null;
  if (hasMore) {
    const last = page[page.length - 1];
    if (last) {
      nextCursor = Buffer.from(`${new Date(last.created_at).toISOString()}|${last.id}`).toString("base64url");
    }
  }
  return { items, nextCursor };
}

export async function getCustomer(id: string): Promise<Customer | null> {
  if (isDemoMode()) return demoGetCustomer(id);
  const r = await queryOne<Record<string, unknown>>(`SELECT * FROM customers WHERE id = $1`, [id]);
  if (!r) return null;
  return {
    id: r.id as string,
    name: r.name as string,
    email: r.email as string,
    tier: r.tier as Customer["tier"],
    lifetimeValueCents: Number(r.lifetime_value_cents ?? 0),
    createdAt: new Date(r.created_at as Date).toISOString(),
  };
}

export async function getUser(id: string): Promise<User | null> {
  if (isDemoMode()) return demoGetUser(id);
  const r = await queryOne<Record<string, unknown>>(`SELECT * FROM users WHERE id = $1`, [id]);
  if (!r) return null;
  return {
    id: r.id as string,
    name: r.name as string,
    email: r.email as string,
    role: r.role as User["role"],
  };
}

export async function listUsers(): Promise<User[]> {
  if (isDemoMode()) return demoListUsers();
  const rows = await query<Record<string, unknown>>(`SELECT * FROM users ORDER BY name`);
  return rows.map((r) => ({
    id: r.id as string,
    name: r.name as string,
    email: r.email as string,
    role: r.role as User["role"],
  }));
}

interface OrderRow extends Record<string, unknown> {
  id: string;
  order_number: string;
  customer_id: string;
  status: string;
  placed_at: Date;
  currency: string;
  subtotal_cents: number;
  shipping_cents: number;
  tax_cents: number;
  total_cents: number;
  carrier: string | null;
  tracking_code: string | null;
  estimated_delivery: Date | null;
  delivered_at: Date | null;
  shipping_address: Record<string, unknown> | null;
}

async function attachItems(orders: OrderRow[]): Promise<Order[]> {
  if (orders.length === 0) return [];
  const ids = orders.map((o) => o.id);
  const itemRows = await query<Record<string, unknown>>(
    `SELECT oi.*, p.name AS product_name, p.sku AS product_sku, p.final_sale
     FROM order_items oi JOIN products p ON p.id = oi.product_id
     WHERE oi.order_id = ANY($1::uuid[])`,
    [ids],
  );
  return orders.map((o) => ({
    id: o.id,
    orderNumber: o.order_number,
    customerId: o.customer_id,
    status: o.status as Order["status"],
    placedAt: new Date(o.placed_at).toISOString(),
    currency: o.currency,
    subtotalCents: Number(o.subtotal_cents),
    shippingCents: Number(o.shipping_cents),
    taxCents: Number(o.tax_cents),
    totalCents: Number(o.total_cents),
    carrier: o.carrier,
    trackingCode: o.tracking_code,
    estimatedDelivery: o.estimated_delivery ? new Date(o.estimated_delivery).toISOString() : null,
    deliveredAt: o.delivered_at ? new Date(o.delivered_at).toISOString() : null,
    shippingAddress: o.shipping_address,
    items: itemRows
      .filter((i) => i.order_id === o.id)
      .map(
        (i): OrderItem => ({
          id: i.product_id as string,
          productId: i.product_id as string,
          name: i.product_name as string,
          sku: i.product_sku as string,
          qty: Number(i.qty),
          unitPriceCents: Number(i.unit_price_cents),
          finalSale: Boolean(i.final_sale),
        }),
      ),
  }));
}

export async function getOrderByNumber(orderNumber: string): Promise<Order | null> {
  const rows = await query<OrderRow>(`SELECT * FROM orders WHERE order_number = $1`, [
    orderNumber.toUpperCase(),
  ]);
  const mapped = await attachItems(rows);
  return mapped[0] ?? null;
}

export async function listOrdersForCustomer(customerId: string, limit = 5): Promise<Order[]> {
  if (isDemoMode()) return demoListOrdersForCustomer(customerId, limit);
  const rows = await query<OrderRow>(
    `SELECT * FROM orders WHERE customer_id = $1 ORDER BY placed_at DESC LIMIT $2`,
    [customerId, limit],
  );
  return attachItems(rows);
}

export async function getProduct(sku: string): Promise<Product | null> {
  const r = await queryOne<Record<string, unknown>>(`SELECT * FROM products WHERE sku = $1`, [
    sku.toUpperCase(),
  ]);
  if (!r) return null;
  return {
    id: r.id as string,
    sku: r.sku as string,
    name: r.name as string,
    priceCents: Number(r.price_cents),
    finalSale: Boolean(r.final_sale),
  };
}

export async function getInventory(sku: string): Promise<InventoryInfo | null> {
  const r = await queryOne<Record<string, unknown>>(
    `SELECT i.qty_available, i.warehouse, i.restock_eta, p.sku, p.name AS product_name
     FROM inventory i JOIN products p ON p.id = i.product_id WHERE p.sku = $1`,
    [sku.toUpperCase()],
  );
  if (!r) return null;
  return {
    sku: r.sku as string,
    productName: r.product_name as string,
    available: Number(r.qty_available),
    warehouse: r.warehouse as string,
    restockEta: r.restock_eta ? new Date(r.restock_eta as Date).toISOString().slice(0, 10) : null,
  };
}

interface PolicyRow extends Record<string, unknown> {
  id: string;
  code: string;
  doc: string;
  title: string;
  body: string;
  tags: string[] | null;
  updated_at: Date;
}

function mapPolicy(r: PolicyRow): PolicyChunk {
  return {
    id: r.id,
    code: r.code,
    doc: r.doc,
    title: r.title,
    body: r.body,
    tags: r.tags ?? [],
    updatedAt: new Date(r.updated_at).toISOString(),
  };
}

export async function listPolicies(): Promise<PolicyChunk[]> {
  if (isDemoMode()) return demoListPolicies();
  const rows = await query<PolicyRow>(`SELECT id, code, doc, title, body, tags, updated_at FROM policies ORDER BY code`);
  return rows.map(mapPolicy);
}

export async function getPolicyByCode(code: string): Promise<PolicyChunk | null> {
  const r = await queryOne<PolicyRow>(
    `SELECT id, code, doc, title, body, tags, updated_at FROM policies WHERE code = $1`,
    [code],
  );
  return r ? mapPolicy(r) : null;
}

export async function saveSetting(key: string, value: unknown): Promise<void> {
  await query(
    `INSERT INTO app_settings (key, value) VALUES ($1, $2)
     ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value`,
    [key, JSON.stringify(value)],
  );
}

export async function getSetting<T>(key: string): Promise<T | null> {
  const r = await queryOne<{ value: unknown }>(`SELECT value FROM app_settings WHERE key = $1`, [key]);
  if (!r) return null;
  return r.value as T;
}
