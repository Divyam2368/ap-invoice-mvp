import { NextResponse } from 'next/server';
import { seedIfEmpty, sql } from '@/lib/db';
    

export async function GET() {
  await seedIfEmpty();
  const vendors = await sql`SELECT id, name, aliases, tax_id AS "taxId", approved FROM vendors ORDER BY id`;
  const purchaseOrders = await sql`
    SELECT po.po_number AS "poNumber", po.vendor_id AS "vendorId", v.name AS "vendorName",
           po.description, po.currency, po.total_amount AS "totalAmount",
           po.remaining_amount AS "remainingAmount", po.allow_split AS "allowSplit", po.status
    FROM purchase_orders po
    JOIN vendors v ON v.id = po.vendor_id
    ORDER BY po.po_number`;

  return NextResponse.json({ vendors, purchaseOrders });
}