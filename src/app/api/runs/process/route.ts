import crypto from 'node:crypto';
import { seedIfEmpty, sql } from '@/lib/db';
import { extractInvoiceFromPdf, generateBuyerSummary } from '@/lib/gemini';
import { matchVendorAndPo } from '@/lib/matcher';
import { evaluateRules, type PriorRunRef } from '@/lib/rules';
import type { PurchaseOrder, RunResult, StageEvent, Vendor } from '@/types/ap';

export const maxDuration = 60;

export async function POST(req: Request) {
  const form = await req.formData();
  const file = form.get('file');

  if (!(file instanceof File)) {
    return Response.json({ error: 'Missing PDF file in form field "file".' }, { status: 400 });
  }
  if (!file.name.toLowerCase().endsWith('.pdf') && file.type !== 'application/pdf') {
    return Response.json({ error: 'Only PDF files are supported.' }, { status: 400 });
  }
  if (file.size > 10 * 1024 * 1024) {
    return Response.json({ error: 'File exceeds 10 MB limit.' }, { status: 400 });
  }

  const buf = Buffer.from(await file.arrayBuffer());
  const fileName = file.name;
  const enc = new TextEncoder();

  const stream = new ReadableStream({
    async start(controller) {
      const send = (event: string, payload: unknown) => {
        controller.enqueue(enc.encode(`event: ${event}\ndata: ${JSON.stringify(payload)}\n\n`));
      };

      const stages: StageEvent[] = [];
      const pushStage = (ev: StageEvent) => {
        const idx = stages.findIndex((s) => s.stage === ev.stage);
        if (idx >= 0) stages[idx] = ev;
        else stages.push(ev);
        send('stage', ev);
      };

      const runStart = Date.now();
      const runId = `RUN-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;

      try {
        await seedIfEmpty();

        // STAGE 1: Ingestion & Hashing
        const s1 = Date.now();
        pushStage({ stage: 1, name: 'Ingestion & Fingerprinting', engine: 'DETERMINISTIC', status: 'RUNNING', ms: 0, summary: 'Validating PDF & computing SHA-256...' });
        const fileHash = crypto.createHash('sha256').update(buf).digest('hex');
        pushStage({
          stage: 1,
          name: 'Ingestion & Fingerprinting',
          engine: 'DETERMINISTIC',
          status: 'PASSED',
          ms: Date.now() - s1,
          summary: `${fileName} (${(buf.length / 1024).toFixed(1)} KB) · SHA-256 ${fileHash.slice(0, 10)}…`,
          data: { fileName, bytes: buf.length, fileHash },
        });

        // STAGE 2: Multimodal Extraction (Gemini)
        const s2 = Date.now();
        pushStage({ stage: 2, name: 'Multimodal PDF Extraction', engine: 'AI', status: 'RUNNING', ms: 0, summary: 'Reading PDF with Gemini vision & structured JSON schema...' });
        const extraction = await extractInvoiceFromPdf(buf);
        pushStage({
          stage: 2,
          name: 'Multimodal PDF Extraction',
          engine: 'AI',
          status: extraction.isScanned || extraction.confidence.overall < 0.8 ? 'WARN' : 'PASSED',
          ms: Date.now() - s2,
          summary: `${extraction.vendorName || 'Unknown Vendor'} · ${extraction.invoiceNumber || 'No Inv #'} · $${extraction.totalAmount?.toLocaleString() ?? '?'} (${extraction.isScanned ? 'Scanned OCR' : 'Digital'}, ${(extraction.confidence.overall * 100).toFixed(0)}% conf)`,
          data: extraction,
        });

        // STAGE 3: Deterministic Vendor & PO Matching
        const s3 = Date.now();
        pushStage({ stage: 3, name: 'Vendor & PO Lookup', engine: 'DETERMINISTIC', status: 'RUNNING', ms: 0, summary: 'Querying approved vendor registry & open PO balances...' });
        const vendors = (await sql`SELECT id, name, aliases, tax_id AS "taxId", approved FROM vendors`) as unknown as Vendor[];
        const pos = (await sql`
          SELECT po_number AS "poNumber", vendor_id AS "vendorId", description, currency,
                 total_amount AS "totalAmount", remaining_amount AS "remainingAmount",
                 allow_split AS "allowSplit", status
          FROM purchase_orders`) as unknown as PurchaseOrder[];
        const match = matchVendorAndPo(extraction, vendors, pos);
        pushStage({
          stage: 3,
          name: 'Vendor & PO Lookup',
          engine: 'DETERMINISTIC',
          status: !match.vendor || !match.po ? 'FAILED' : match.poMatch.matchType === 'IMPLIED' ? 'WARN' : 'PASSED',
          ms: Date.now() - s3,
          summary: match.matchNote,
          data: { vendor: match.vendor, poMatch: match.poMatch },
        });

        // STAGE 4: Deterministic Validation & Fraud Rules
        const s4 = Date.now();
        pushStage({ stage: 4, name: 'Validation & Fraud Engine', engine: 'DETERMINISTIC', status: 'RUNNING', ms: 0, summary: 'Running duplicate, math, tolerance & cap checks...' });
        const priorRuns = (await sql`
          SELECT id, file_hash AS "fileHash", vendor_id AS "vendorId", invoice_number AS "invoiceNumber", decision
          FROM invoice_runs`) as unknown as PriorRunRef[];
        const { rules, decision, poMatch } = evaluateRules({
          fileHash,
          ext: extraction,
          vendor: match.vendor,
          po: match.po,
          poMatch: match.poMatch,
          matchNote: match.matchNote,
          priorRuns,
        });
        const failCount = rules.filter((r) => r.status === 'FAIL').length;
        const warnCount = rules.filter((r) => r.status === 'WARN').length;
        pushStage({
          stage: 4,
          name: 'Validation & Fraud Engine',
          engine: 'DETERMINISTIC',
          status: decision === 'REJECTED' || decision === 'NEEDS_REVIEW' ? 'FAILED' : warnCount > 0 ? 'WARN' : 'PASSED',
          ms: Date.now() - s4,
          summary: `${decision} · ${rules.length - failCount - warnCount} passed, ${warnCount} warn, ${failCount} failed`,
          data: { decision, rules, poMatch },
        });

        // STAGE 5: Plain-English Buyer Summary & Atomic DB Commit
        const s5 = Date.now();
        pushStage({ stage: 5, name: 'Audit Summary & Ledger Commit', engine: 'AI', status: 'RUNNING', ms: 0, summary: 'Drafting AP buyer brief & committing ledger updates...' });
        const summary = await generateBuyerSummary({ decision, extraction, poMatch, rules });

        if (decision === 'APPROVED' && match.po && poMatch.remainingAfter != null) {
          const nextStatus = poMatch.remainingAfter <= 0.01 ? 'CLOSED' : 'PARTIAL';
          await sql`
            UPDATE purchase_orders
            SET remaining_amount = ${poMatch.remainingAfter}, status = ${nextStatus}
            WHERE po_number = ${match.po.poNumber}`;
        }

        const totalMs = Date.now() - runStart;
        pushStage({
          stage: 5,
          name: 'Audit Summary & Ledger Commit',
          engine: 'AI',
          status: decision === 'APPROVED' ? 'PASSED' : decision === 'NEEDS_REVIEW' ? 'WARN' : 'FAILED',
          ms: Date.now() - s5,
          summary: decision === 'APPROVED' && match.po
            ? `Committed run & updated ${match.po.poNumber} remaining balance to $${poMatch.remainingAfter?.toLocaleString()}.`
            : 'Committed audit trail (PO balance unchanged).',
          data: { summary },
        });

        const createdAt = new Date().toISOString();
       await sql`
  INSERT INTO invoice_runs (
    id, created_at, file_name, file_hash, vendor_id, invoice_number, po_number,
    total_amount, decision, summary, extraction, po_match, rules, stages, total_ms
  ) VALUES (
    ${runId}, ${createdAt}, ${fileName}, ${fileHash}, ${match.vendor?.id ?? null},
    ${extraction.invoiceNumber}, ${poMatch.poNumber}, ${extraction.totalAmount},
    ${decision}, ${summary}, ${JSON.stringify(extraction)}::jsonb,
    ${JSON.stringify(poMatch)}::jsonb, ${JSON.stringify(rules)}::jsonb,
    ${JSON.stringify(stages)}::jsonb, ${totalMs}
  )`;

        const result: RunResult = {
          id: runId,
          createdAt,
          fileName,
          fileHash,
          decision,
          summary,
          extraction,
          poMatch,
          rules,
          stages,
          totalMs,
        };
        send('complete', result);
      } catch (err) {
        console.error('[PIPELINE ERROR]', err);
        send('error', { message: err instanceof Error ? err.message : 'Pipeline execution failed' });
      } finally {
        controller.close();
      }
    },
  });

  return new Response(stream, {
    headers: {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
    },
  });
}