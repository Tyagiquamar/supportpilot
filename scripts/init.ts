import fs from "node:fs";
import path from "node:path";
import { Pool } from "pg";
import { getConfig } from "../src/lib/config";
import { embed } from "../src/lib/llm/embed";
import {
  CASES,
  CUSTOMERS,
  FIXED_NOW,
  ORDERS,
  POLICIES,
  PRODUCTS,
  USERS,
  computeTotals,
  daysAgo,
  ticketFlagsForCase,
} from "../seed-data";

async function main(): Promise<void> {
  const cfg = getConfig();
  const pool = new Pool({ connectionString: cfg.DATABASE_URL, max: 3 });

  const schemaPath = path.join(process.cwd(), "db", "schema.sql");
  const schemaSql = fs.readFileSync(schemaPath, "utf8");
  await pool.query(schemaSql);
  console.log("schema applied");

  for (const u of USERS) {
    await pool.query(
      `INSERT INTO users (name, email, role) VALUES ($1,$2,$3)
       ON CONFLICT (email) DO UPDATE SET name = EXCLUDED.name, role = EXCLUDED.role`,
      [u.name, u.email, u.role],
    );
  }
  console.log(`users: ${USERS.length}`);

  const customerIdByKey = new Map<string, string>();
  for (const c of CUSTOMERS) {
    const res = await pool.query<{ id: string }>(
      `INSERT INTO customers (name, email, tier, lifetime_value_cents)
       VALUES ($1,$2,$3,$4)
       ON CONFLICT (email) DO UPDATE SET name = EXCLUDED.name, tier = EXCLUDED.tier
       RETURNING id`,
      [c.name, c.email, c.tier, c.lifetimeValueCents],
    );
    customerIdByKey.set(c.key, res.rows[0]!.id);
  }
  console.log(`customers: ${CUSTOMERS.length}`);

  const productIdBySku = new Map<string, string>();
  for (const p of PRODUCTS) {
    const res = await pool.query<{ id: string }>(
      `INSERT INTO products (sku, name, price_cents, final_sale)
       VALUES ($1,$2,$3,$4)
       ON CONFLICT (sku) DO UPDATE SET name = EXCLUDED.name, price_cents = EXCLUDED.price_cents, final_sale = EXCLUDED.final_sale
       RETURNING id`,
      [p.sku, p.name, p.priceCents, p.finalSale ?? false],
    );
    productIdBySku.set(p.sku, res.rows[0]!.id);
    const eta = p.restockEta ? `'${p.restockEta}'::date` : "NULL";
    await pool.query(
      `INSERT INTO inventory (product_id, warehouse, qty_available, restock_eta)
       VALUES ($1,'US-WEST',$2, ${eta})
       ON CONFLICT (product_id, warehouse) DO UPDATE SET qty_available = EXCLUDED.qty_available, restock_eta = EXCLUDED.restock_eta`,
      [res.rows[0]!.id, p.stock],
    );
  }
  console.log(`products: ${PRODUCTS.length}`);

  for (const o of ORDERS) {
    const customerId = customerIdByKey.get(o.customerKey);
    if (!customerId) throw new Error(`Missing customer ${o.customerKey}`);
    const totals = computeTotals(o.items);
    const placedAt = daysAgo(o.placedDaysAgo);
    const est = o.estimatedInDays != null ? new Date(placedAt.getTime() + o.estimatedInDays * 86_400_000) : null;
    const delivered = o.deliveredDaysAgo != null ? isoDate(daysAgo(o.deliveredDaysAgo)) : null;
    const tracking = o.carrier ? `1Z${o.orderNumber.replace("ORD-", "")}${o.customerKey.toUpperCase().slice(0, 3)}US` : null;
    await pool.query(
      `INSERT INTO orders (order_number, customer_id, status, placed_at, currency,
         subtotal_cents, shipping_cents, tax_cents, total_cents,
         carrier, tracking_code, estimated_delivery, delivered_at, shipping_address)
       VALUES ($1,$2,$3,$4,'USD',$5,$6,$7,$8,$9,$10,$11,$12,$13)
       ON CONFLICT (order_number) DO UPDATE SET
         status = EXCLUDED.status, placed_at = EXCLUDED.placed_at,
         subtotal_cents = EXCLUDED.subtotal_cents, shipping_cents = EXCLUDED.shipping_cents,
         tax_cents = EXCLUDED.tax_cents, total_cents = EXCLUDED.total_cents,
         carrier = EXCLUDED.carrier, tracking_code = EXCLUDED.tracking_code,
         estimated_delivery = EXCLUDED.estimated_delivery, delivered_at = EXCLUDED.delivered_at`,
      [
        o.orderNumber,
        customerId,
        o.status,
        placedAt.toISOString(),
        totals.subtotalCents,
        totals.shippingCents,
        totals.taxCents,
        totals.totalCents,
        o.carrier ?? null,
        tracking,
        est ? isoDate(est) : null,
        delivered,
        JSON.stringify({ line1: "42 Example St", city: "Portland", region: "OR", postal: "97201", country: "US" }),
      ],
    );
    for (const [sku, qty] of o.items) {
      const productId = productIdBySku.get(sku);
      if (!productId) throw new Error(`Missing product ${sku}`);
      const price = PRODUCTS.find((p) => p.sku === sku)!.priceCents;
      await pool.query(
        `INSERT INTO order_items (order_id, product_id, qty, unit_price_cents)
         VALUES ((SELECT id FROM orders WHERE order_number = $1), $2, $3, $4)
         ON CONFLICT (order_id, product_id) DO UPDATE SET qty = EXCLUDED.qty, unit_price_cents = EXCLUDED.unit_price_cents`,
        [o.orderNumber, productId, qty, price],
      );
    }
  }
  console.log(`orders: ${ORDERS.length}`);

  for (const pol of POLICIES) {
    const emb = embed(`${pol.title}\n${pol.body}\n${pol.tags.join(" ")}`);
    await pool.query(
      `INSERT INTO policies (code, doc, title, body, tags, embedding, updated_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7)
       ON CONFLICT (code) DO UPDATE SET doc = EXCLUDED.doc, title = EXCLUDED.title,
         body = EXCLUDED.body, tags = EXCLUDED.tags, embedding = EXCLUDED.embedding, updated_at = EXCLUDED.updated_at`,
      [pol.code, pol.doc, pol.title, pol.body, pol.tags, JSON.stringify(emb), FIXED_NOW.toISOString()],
    );
  }
  console.log(`policies: ${POLICIES.length}`);

  let vecEnabled = false;
  try {
    const col = await pool.query(
      `SELECT 1 AS ok FROM information_schema.columns WHERE table_name='policies' AND column_name='embedding_vec'`,
    );
    if ((col.rowCount ?? 0) > 0) {
      for (const pol of POLICIES) {
        const emb = embed(`${pol.title}\n${pol.body}\n${pol.tags.join(" ")}`);
        await pool.query(`UPDATE policies SET embedding_vec = $2::vector WHERE code = $1`, [
          pol.code,
          `[${emb.join(",")}]`,
        ]);
      }
      vecEnabled = true;
    }
  } catch {
    vecEnabled = false;
  }
  await pool.query(
    `INSERT INTO app_settings (key, value) VALUES ('vec_enabled', $1)
     ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value`,
    [vecEnabled],
  );
  console.log(`pgvector enabled: ${vecEnabled}`);

  const orderCustomerByNumber = new Map<string, string>();
  for (const o of ORDERS) orderCustomerByNumber.set(o.orderNumber, o.customerKey);

  function customerForCase(text: string): string {
    const m = text.match(/\bORD-\d+\b/);
    if (m) {
      const key = orderCustomerByNumber.get(m[0]!);
      if (key) return key;
    }
    return "daniel";
  }

  let i = 0;
  for (const c of CASES) {
    i += 1;
    const flags = ticketFlagsForCase(c);
    const custKey = customerForCase(`${c.subject}\n${c.body}`);
    const customerId = customerIdByKey.get(custKey)!;
    const createdAt = new Date(FIXED_NOW.getTime() - (CASES.length - i) * 47 * 60_000);
    await pool.query(
      `INSERT INTO tickets (ref, customer_id, subject, body, channel, status, priority, trust_flagged, injection_patterns, created_at)
       VALUES ($1,$2,$3,$4,$5,'open',$6,$7,$8,$9)
       ON CONFLICT (ref) DO UPDATE SET subject = EXCLUDED.subject, body = EXCLUDED.body,
         channel = EXCLUDED.channel, priority = EXCLUDED.priority,
         trust_flagged = EXCLUDED.trust_flagged, injection_patterns = EXCLUDED.injection_patterns`,
      [c.id, customerId, c.subject, c.body, c.channel, c.priority, flags.trustFlagged, flags.patterns, createdAt.toISOString()],
    );
  }
  console.log(`tickets: ${CASES.length}`);

  await pool.end();
  console.log("seed complete");
}

function isoDate(d: Date): string {
  return d.toISOString().slice(0, 10);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
