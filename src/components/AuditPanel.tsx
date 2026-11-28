'use client';

import { useState } from 'react';
import {
  CheckCircle2,
  AlertTriangle,
  XCircle,
  Sparkles,
  Cpu,
  ChevronDown,
  ChevronUp,
  ScanLine,
  FileText,
  ArrowRight,
} from 'lucide-react';
import type { Decision, RunResult } from '@/types/ap';

const money = (n: number | null | undefined) =>
  n == null ? '—' : `$${n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

export function DecisionBadge({ decision, lg = false }: { decision: Decision; lg?: boolean }) {
  const styles: Record<Decision, string> = {
    APPROVED: 'bg-emerald-50 text-emerald-700 border-emerald-200',
    NEEDS_REVIEW: 'bg-amber-50 text-amber-800 border-amber-200',
    REJECTED: 'bg-rose-50 text-rose-700 border-rose-200',
  };
  const Icon = decision === 'APPROVED' ? CheckCircle2 : decision === 'NEEDS_REVIEW' ? AlertTriangle : XCircle;
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full border font-semibold ${styles[decision]} ${
        lg ? 'px-3.5 py-1.5 text-sm' : 'px-2.5 py-0.5 text-xs'
      }`}
    >
      <Icon className={lg ? 'h-4 w-4' : 'h-3.5 w-3.5'} />
      {decision.replace('_', ' ')}
    </span>
  );
}

export function AuditPanel({ run }: { run: RunResult }) {
  const [showRaw, setShowRaw] = useState(false);
  const ext = run.extraction;
  const pm = run.poMatch;

  return (
    <div className="space-y-5">
      {/* Decision & Buyer Explanation */}
      <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-4">
          <div className="flex items-center gap-3">
            <DecisionBadge decision={run.decision} lg />
            <div>
              <div className="text-sm font-semibold text-slate-900">{run.fileName}</div>
              <div className="text-xs text-slate-500">
                {run.id} · Completed in {(run.totalMs / 1000).toFixed(2)}s · SHA-256 {run.fileHash.slice(0, 10)}…
              </div>
            </div>
          </div>
          {ext && (
            <span
              className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-xs font-medium ${
                ext.isScanned ? 'bg-purple-50 text-purple-700' : 'bg-slate-100 text-slate-700'
              }`}
            >
              {ext.isScanned ? <ScanLine className="h-3.5 w-3.5" /> : <FileText className="h-3.5 w-3.5" />}
              {ext.isScanned ? 'Scanned Image PDF (Vision OCR)' : 'Digital Text PDF'}
            </span>
          )}
        </div>

        <div className="mt-4 rounded-lg border border-indigo-100 bg-indigo-50/60 p-4">
          <div className="mb-1 flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-indigo-700">
            <Sparkles className="h-3.5 w-3.5" />
            Plain-English AP Decision Summary
          </div>
          <p className="text-sm leading-relaxed text-slate-800">{run.summary}</p>
        </div>
      </div>

      {/* Extracted Data + PO Math */}
      <div className="grid gap-5 lg:grid-cols-2">
        {/* Extracted Fields */}
        <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs">
          <div className="mb-3 flex items-center justify-between">
            <h3 className="text-sm font-semibold text-slate-900">Extracted Invoice Data</h3>
            <span className="inline-flex items-center gap-1 rounded bg-violet-50 px-2 py-0.5 text-[11px] font-medium text-violet-700">
              <Sparkles className="h-3 w-3" /> AI Extraction
            </span>
          </div>

          {ext ? (
            <div className="space-y-4">
              <dl className="grid grid-cols-2 gap-x-4 gap-y-2.5 text-sm">
                <div>
                  <dt className="text-xs text-slate-500">Vendor</dt>
                  <dd className="font-medium text-slate-900">{ext.vendorName || <span className="text-rose-600">Missing</span>}</dd>
                </div>
                <div>
                  <dt className="text-xs text-slate-500">Invoice #</dt>
                  <dd className="font-mono font-medium text-slate-900">
                    {ext.invoiceNumber || <span className="text-rose-600">Missing</span>}
                  </dd>
                </div>
                <div>
                  <dt className="text-xs text-slate-500">Invoice Date</dt>
                  <dd className="font-medium text-slate-900">{ext.invoiceDate || <span className="text-rose-600">Missing</span>}</dd>
                </div>
                <div>
                  <dt className="text-xs text-slate-500">Printed PO Ref</dt>
                  <dd className="font-mono font-medium text-slate-900">
                    {ext.poReference || <span className="text-amber-600">None (Implied Lookup)</span>}
                  </dd>
                </div>
                <div>
                  <dt className="text-xs text-slate-500">Subtotal / Tax</dt>
                  <dd className="tabular-nums text-slate-800">
                    {money(ext.subtotal)} / {ext.taxIncluded ? 'Included' : money(ext.taxAmount)}
                  </dd>
                </div>
                <div>
                  <dt className="text-xs text-slate-500">Total ({ext.currency})</dt>
                  <dd className="text-base font-bold tabular-nums text-slate-950">{money(ext.totalAmount)}</dd>
                </div>
              </dl>

              {/* Confidence Bar */}
              <div className="rounded-lg bg-slate-50 p-3">
                <div className="mb-1 flex justify-between text-xs text-slate-600">
                  <span>Extraction Confidence (Overall / Total)</span>
                  <span className="font-mono font-semibold">
                    {(ext.confidence.overall * 100).toFixed(0)}% / {(ext.confidence.totalAmount * 100).toFixed(0)}%
                  </span>
                </div>
                <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-200">
                  <div
                    className={`h-full rounded-full ${ext.confidence.overall >= 0.8 ? 'bg-emerald-500' : 'bg-amber-500'}`}
                    style={{ width: `${Math.min(100, ext.confidence.overall * 100)}%` }}
                  />
                </div>
              </div>

              {/* Line Items */}
              {ext.lineItems.length > 0 && (
                <div>
                  <div className="mb-1.5 text-xs font-medium text-slate-500">Line Items ({ext.lineItems.length})</div>
                  <div className="divide-y divide-slate-100 rounded-lg border border-slate-100 text-xs">
                    {ext.lineItems.map((it, i) => (
                      <div key={i} className="flex items-center justify-between gap-3 px-3 py-2">
                        <span className="text-slate-700">{it.desc}</span>
                        <span className="shrink-0 font-mono font-medium text-slate-900">{money(it.amount)}</span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          ) : (
            <p className="text-sm text-slate-500">No extraction data available.</p>
          )}
        </div>

        {/* PO Match & Balance Math */}
        <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs">
          <div className="mb-3 flex items-center justify-between">
            <h3 className="text-sm font-semibold text-slate-900">PO Match & Split Balance Math</h3>
            <span className="inline-flex items-center gap-1 rounded bg-sky-50 px-2 py-0.5 text-[11px] font-medium text-sky-700">
              <Cpu className="h-3 w-3" /> Deterministic
            </span>
          </div>

          <div className="space-y-4">
            <div className="grid grid-cols-2 gap-3 text-sm">
              <div className="rounded-lg border border-slate-100 bg-slate-50 p-3">
                <div className="text-xs text-slate-500">Matched PO</div>
                <div className="mt-0.5 font-mono text-base font-bold text-slate-900">{pm.poNumber || 'Unmatched'}</div>
              </div>
              <div className="rounded-lg border border-slate-100 bg-slate-50 p-3">
                <div className="text-xs text-slate-500">Match Method</div>
                <div className="mt-0.5 text-base font-semibold text-slate-900">{pm.matchType}</div>
              </div>
            </div>

            {pm.matched ? (
              <div className="rounded-lg border border-slate-200 p-4">
                <div className="flex items-center justify-between text-xs text-slate-500">
                  <span>Original PO Total</span>
                  <span className="font-mono font-medium text-slate-700">{money(pm.poTotal)}</span>
                </div>
                <div className="mt-3 flex items-center justify-between gap-2 rounded-md bg-slate-50 px-3 py-2.5">
                  <div>
                    <div className="text-[11px] text-slate-500">Remaining Before</div>
                    <div className="font-mono text-sm font-bold text-slate-900">{money(pm.remainingBefore)}</div>
                  </div>
                  <ArrowRight className="h-4 w-4 text-slate-400" />
                  <div className="text-right">
                    <div className="text-[11px] text-slate-500">Remaining After</div>
                    <div className="font-mono text-sm font-bold text-emerald-700">{money(pm.remainingAfter)}</div>
                  </div>
                </div>
                {pm.varianceAmount != null && (
                  <div className="mt-3 flex items-center justify-between text-xs">
                    <span className="text-slate-500">Variance vs. Remaining Balance</span>
                    <span
                      className={`font-mono font-semibold ${
                        pm.varianceAmount > 0 ? 'text-amber-700' : 'text-slate-700'
                      }`}
                    >
                      {pm.varianceAmount > 0 ? '+' : ''}
                      {money(pm.varianceAmount)} ({pm.variancePct != null && pm.variancePct > 0 ? '+' : ''}
                      {pm.variancePct ?? 0}%)
                    </span>
                  </div>
                )}
              </div>
            ) : (
              <div className="rounded-lg border border-rose-100 bg-rose-50/50 p-4 text-sm text-rose-800">
                No valid Purchase Order balance could be linked. PO ledger remains untouched.
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Deterministic Rule Audit Table */}
      <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs">
        <div className="mb-3 flex items-center justify-between">
          <h3 className="text-sm font-semibold text-slate-900">
            Deterministic Rule Engine Audit ({run.rules.length} Checks)
          </h3>
          <button
            onClick={() => setShowRaw((v) => !v)}
            className="inline-flex items-center gap-1 text-xs font-medium text-slate-500 hover:text-slate-900"
          >
            {showRaw ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
            {showRaw ? 'Hide Raw JSON' : 'Inspect Raw JSON'}
          </button>
        </div>

        <div className="divide-y divide-slate-100">
          {run.rules.map((r) => {
            const badge =
              r.status === 'PASS'
                ? 'bg-emerald-50 text-emerald-700'
                : r.status === 'WARN'
                  ? 'bg-amber-50 text-amber-800'
                  : 'bg-rose-50 text-rose-700';
            return (
              <div key={r.code} className="flex flex-col gap-1 py-2.5 sm:flex-row sm:items-center sm:justify-between">
                <div className="flex items-center gap-2.5">
                  <span className={`w-14 shrink-0 rounded px-2 py-0.5 text-center text-[11px] font-bold ${badge}`}>
                    {r.status}
                  </span>
                  <span className="font-mono text-xs font-semibold text-slate-800">{r.code}</span>
                </div>
                <p className="text-xs text-slate-600 sm:max-w-[65%] sm:text-right">{r.message}</p>
              </div>
            );
          })}
        </div>

        {showRaw && (
          <pre className="mt-4 max-h-80 overflow-auto rounded-lg bg-slate-950 p-4 text-xs text-slate-200">
            {JSON.stringify({ extraction: run.extraction, poMatch: run.poMatch, rules: run.rules }, null, 2)}
          </pre>
        )}
      </div>
    </div>
  );
}