import { NextResponse } from 'next/server';
import { seedIfEmpty, sql } from '@/lib/db';


export async function GET() {
  await seedIfEmpty();
  const runs = await sql`
    SELECT id, created_at AS "createdAt", file_name AS "fileName", file_hash AS "fileHash",
           decision, summary, extraction, po_match AS "poMatch", rules, stages, total_ms AS "totalMs"
    FROM invoice_runs
    ORDER BY created_at DESC
    LIMIT 100`;
  return NextResponse.json({ runs });
}