import { neon } from '@neondatabase/serverless';

export const sql = neon(process.env.DATABASE_URL!);

export const SEED_VENDORS = [
  { id: 'V-001', name: 'Apex Cloud Corp', aliases: ['Apex Cloud', 'Apex Cloud Corporation'], taxId: 'US-84-2291041', approved: true },
  { id: 'V-002', name: 'Vertex Consulting LLC', aliases: ['Vertex Consulting', 'Vertex LLC'], taxId: 'US-91-7740218', approved: true },
  { id: 'V-003', name: 'BrightOffice Supply Co.', aliases: ['BrightOffice', 'BrightOffice Supply'], taxId: 'US-37-5501924', approved: true },
  { id: 'V-004', name: 'Nova Industrial Equip', aliases: ['Nova Industrial', 'Nova Industrial Equipment'], taxId: 'US-62-1184930', approved: true },
];

export const SEED_POS = [
  { poNumber: 'PO-2026-101', vendorId: 'V-001', description: 'Annual Cloud Infrastructure Hosting', currency: 'USD', total: 10000, allowSplit: false },
  { poNumber: 'PO-2026-102', vendorId: 'V-002', description: 'Q4 ERP Migration Advisory (2 Milestones)', currency: 'USD', total: 20000, allowSplit: true },
  { poNumber: 'PO-2026-103', vendorId: 'V-003', description: 'Ergonomic Workstations & Office Bundle', currency: 'USD', total: 4000, allowSplit: false },
  { poNumber: 'PO-2026-104', vendorId: 'V-004', description: 'Warehouse Automation Server Rack', currency: 'USD', total: 65000, allowSplit: true },
];

export async function ensureSchema() {
  await sql`
    CREATE TABLE IF NOT EXISTS vendors (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      aliases JSONB NOT NULL DEFAULT '[]',
      tax_id TEXT NOT NULL,
      approved BOOLEAN NOT NULL DEFAULT true
    )`;

  await sql`
    CREATE TABLE IF NOT EXISTS purchase_orders (
      po_number TEXT PRIMARY KEY,
      vendor_id TEXT NOT NULL REFERENCES vendors(id),
      description TEXT NOT NULL,
      currency TEXT NOT NULL DEFAULT 'USD',
      total_amount DOUBLE PRECISION NOT NULL,
      remaining_amount DOUBLE PRECISION NOT NULL,
      allow_split BOOLEAN NOT NULL DEFAULT false,
      status TEXT NOT NULL DEFAULT 'OPEN'
    )`;

  await sql`
    CREATE TABLE IF NOT EXISTS invoice_runs (
      id TEXT PRIMARY KEY,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      file_name TEXT NOT NULL,
      file_hash TEXT NOT NULL,
      vendor_id TEXT,
      invoice_number TEXT,
      po_number TEXT,
      total_amount DOUBLE PRECISION,
      decision TEXT NOT NULL,
      summary TEXT NOT NULL,
      extraction JSONB,
      po_match JSONB NOT NULL,
      rules JSONB NOT NULL,
      stages JSONB NOT NULL,
      total_ms INTEGER NOT NULL
    )`;
}

export async function seedIfEmpty() {
  await ensureSchema();
  const [{ count }] = await sql`SELECT COUNT(*)::int AS count FROM vendors`;
  if (count === 0) await seedRows();
}

export async function resetDemoDb() {
  await ensureSchema();
  await sql`TRUNCATE TABLE invoice_runs, purchase_orders, vendors`;
  await seedRows();
}

async function seedRows() {
  for (const v of SEED_VENDORS) {
    await sql`
      INSERT INTO vendors (id, name, aliases, tax_id, approved)
      VALUES (${v.id}, ${v.name}, ${JSON.stringify(v.aliases)}::jsonb, ${v.taxId}, ${v.approved})`;
  }
  for (const po of SEED_POS) {
    await sql`
      INSERT INTO purchase_orders (po_number, vendor_id, description, currency, total_amount, remaining_amount, allow_split, status)
      VALUES (${po.poNumber}, ${po.vendorId}, ${po.description}, ${po.currency}, ${po.total}, ${po.total}, ${po.allowSplit}, 'OPEN')`;
  }
}