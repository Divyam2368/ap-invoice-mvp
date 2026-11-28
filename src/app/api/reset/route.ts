import { NextResponse } from 'next/server';
import { resetDemoDb } from '@/lib/db';

export async function POST() {
  await resetDemoDb();
  return NextResponse.json({ ok: true });
}