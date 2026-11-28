'use client';

import { useCallback, useEffect, useState } from 'react';
import {
  Upload,
  PlayCircle,
  History,
  Database,
  RotateCcw,
  CheckCircle2,
  AlertTriangle,
  XCircle,
  Loader2,
  Sparkles,
  Cpu,
  ShieldCheck,
  Search,
} from 'lucide-react';
import { AuditPanel, DecisionBadge } from '@/components/AuditPanel';
import type { Decision, PurchaseOrder, RunResult, StageEvent, Vendor } from '@/types/ap';

type Tab = 'live' | 'history' | 'ledger';
type LedgerPO = PurchaseOrder & { vendorName: string };

const INITIAL_STAGES: StageEvent[] = [
  { stage: 1, name: 'Ingestion & Fingerprinting', engine: 'DETERMINISTIC', status: 'PENDING', ms: 0, summary: 'Waiting for PDF...' },
  { stage: 2, name: 'Multimodal PDF Extraction', engine: 'AI', status: 'PENDING', ms: 0, summary: 'Gemini structured JSON & vision OCR' },
  { stage: 3, name: 'Vendor & PO Lookup', engine: 'DETERMINISTIC', status: 'PENDING', ms: 0, summary: 'Allowlist + explicit/implied PO match' },
  { stage: 4, name: 'Validation & Fraud Engine', engine: 'DETERMINISTIC', status: 'PENDING', ms: 0, summary: 'Duplicates, math, tolerance & cap rules' },
  { stage: 5, name: 'Audit Summary & Ledger Commit', engine: 'AI', status: 'PENDING', ms: 0, summary: 'Buyer brief & atomic PO balance update' },
];

;const money = (n: number) => `$${n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

export default function HomePage() {
  const [tab, setTab] = useState<Tab>('live');
  const [stages, setStages] = useState<StageEvent[]>(INITIAL_STAGES);
  const [running, setRunning] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [currentRun, setCurrentRun] = useState<RunResult | null>(null);
  const [dragOver, setDragOver] = useState(false);

  const [runs, setRuns] = useState<RunResult[]>([]);
  const [selectedRun, setSelectedRun] = useState<RunResult | null>(null);
  const [filterDecision, setFilterDecision] = useState<Decision | 'ALL'>('ALL');
  const [query, setQuery] = useState('');

  const [vendors, setVendors] = useState<Vendor[]>([]);
  const [pos, setPos] = useState<LedgerPO[]>([]);
  const [resetting, setResetting] = useState(false);

  const refreshData = useCallback(async () => {
    const [rRes, lRes] = await Promise.all([
      fetch('/api/runs', { cache: 'no-store' }),
      fetch('/api/ledger', { cache: 'no-store' }),
    ]);
    if (rRes.ok) {
      const { runs: list } = await rRes.json();
      setRuns(list || []);
    }
    if (lRes.ok) {
      const { vendors: v, purchaseOrders: p } = await lRes.json();
      setVendors(v || []);
      setPos(p || []);
    }
  }, []);

  useEffect(() => {
    refreshData();
  }, [refreshData]);

  async function processFile(file: File) {
    if (!file.name.toLowerCase().endsWith('.pdf')) {
      setError('Please upload a PDF file.');
      return;
    }
    setTab('live');
    setError(null);
    setCurrentRun(null);
    setStages(INITIAL_STAGES);
    setRunning(true);

    try {
      const fd = new FormData();
      fd.append('file', file);
      const res = await fetch('/api/runs/process', { method: 'POST', body: fd });

      if (!res.ok || !res.body) {
        const j = await res.json().catch(() => ({}));
        throw new Error(j.error || `Request failed (${res.status})`);
      }

      const reader = res.body.getReader();
      const dec = new TextDecoder();
      let buf = '';

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buf += dec.decode(value, { stream: true });

        const frames = buf.split('\n\n');
        buf = frames.pop() || '';

        for (const frame of frames) {
          let evName = 'message';
          let dataStr = '';
          for (const line of frame.split('\n')) {
            if (line.startsWith('event:')) evName = line.slice(6).trim();
            else if (line.startsWith('data:')) dataStr += line.slice(5).trim();
          }
          if (!dataStr) continue;
          const payload = JSON.parse(dataStr);

          if (evName === 'stage') {
            setStages((prev) => prev.map((s) => (s.stage === payload.stage ? payload : s)));
          } else if (evName === 'complete') {
            setCurrentRun(payload);
            await refreshData();
          } else if (evName === 'error') {
            setError(payload.message || 'Pipeline failed');
          }
        }
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Unexpected upload error');
    } finally {
      setRunning(false);
    }
  }

  async function handleReset() {
    setResetting(true);
    await fetch('/api/reset', { method: 'POST' });
    setCurrentRun(null);
    setSelectedRun(null);
    setStages(INITIAL_STAGES);
    setError(null);
    await refreshData();
    setResetting(false);
  }

  const filteredRuns = runs.filter((r) => {
    if (filterDecision !== 'ALL' && r.decision !== filterDecision) return false;
    if (!query.trim()) return true;
    const q = query.toLowerCase();
    return (
      r.fileName.toLowerCase().includes(q) ||
      (r.extraction?.vendorName || '').toLowerCase().includes(q) ||
      (r.extraction?.invoiceNumber || '').toLowerCase().includes(q) ||
      (r.poMatch.poNumber || '').toLowerCase().includes(q)
    );
  });

  const stats = {
    total: runs.length,
    approved: runs.filter((r) => r.decision === 'APPROVED').length,
    review: runs.filter((r) => r.decision === 'NEEDS_REVIEW').length,
    rejected: runs.filter((r) => r.decision === 'REJECTED').length,
  };

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900">
      {/* Header */}
      <header className="sticky top-0 z-20 border-b border-slate-200 bg-white/95 backdrop-blur">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-4 px-5 py-3.5">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-slate-900 text-white">
              <ShieldCheck className="h-5 w-5" />
            </div>
            <div>
              <h1 className="text-base font-bold leading-tight text-slate-950">AP Invoice Autopilot</h1>
              <p className="text-xs text-slate-500">Multimodal PDF Extraction + Deterministic PO Controls</p>
            </div>
          </div>

          <nav className="flex items-center gap-1 rounded-lg bg-slate-100 p-1 text-xs font-medium">
            <button
              onClick={() => setTab('live')}
              className={`flex items-center gap-1.5 rounded-md px-3 py-1.5 transition ${
                tab === 'live' ? 'bg-white text-slate-950 shadow-xs' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <PlayCircle className="h-3.5 w-3.5" /> Live Run
            </button>
            <button
              onClick={() => setTab('history')}
              className={`flex items-center gap-1.5 rounded-md px-3 py-1.5 transition ${
                tab === 'history' ? 'bg-white text-slate-950 shadow-xs' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <History className="h-3.5 w-3.5" /> Dashboard ({runs.length})
            </button>
            <button
              onClick={() => setTab('ledger')}
              className={`flex items-center gap-1.5 rounded-md px-3 py-1.5 transition ${
                tab === 'ledger' ? 'bg-white text-slate-950 shadow-xs' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Database className="h-3.5 w-3.5" /> PO Ledger ({pos.length})
            </button>
          </nav>

          <button
            onClick={handleReset}
            disabled={resetting || running}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
          >
            <RotateCcw className={`h-3.5 w-3.5 ${resetting ? 'animate-spin' : ''}`} />
            Reset Demo DB
          </button>
        </div>
      </header>

      <main className="mx-auto max-w-6xl px-5 py-6">
        {/* TAB 1: LIVE RUN */}
        {tab === 'live' && (
          <div className="space-y-6">
            {/* Upload Dropzone */}
            <label
              onDragOver={(e) => {
                e.preventDefault();
                setDragOver(true);
              }}
              onDragLeave={() => setDragOver(false)}
              onDrop={(e) => {
                e.preventDefault();
                setDragOver(false);
                const f = e.dataTransfer.files?.[0];
                if (f && !running) processFile(f);
              }}
              className={`flex cursor-pointer flex-col items-center justify-center rounded-xl border-2 border-dashed p-7 text-center transition ${
                dragOver
                  ? 'border-indigo-500 bg-indigo-50/50'
                  : 'border-slate-300 bg-white hover:border-slate-400'
              } ${running ? 'pointer-events-none opacity-60' : ''}`}
            >
              <input
                type="file"
                accept="application/pdf"
                className="hidden"
                disabled={running}
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) processFile(f);
                  e.target.value = '';
                }}
              />
              <div className="mb-2 flex h-11 w-11 items-center justify-center rounded-full bg-slate-100 text-slate-700">
                {running ? <Loader2 className="h-5 w-5 animate-spin text-indigo-600" /> : <Upload className="h-5 w-5" />}
              </div>
              <p className="text-sm font-semibold text-slate-900">
                {running ? 'Processing invoice live through 5 stages…' : 'Drop a vendor invoice PDF here, or click to upload'}
              </p>
              <p className="mt-1 text-xs text-slate-500">
                Supports digital PDFs & scanned images · Runs real Gemini extraction + live Postgres PO validation
              </p>
            </label>

            {error && (
              <div className="rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">{error}</div>
            )}

            {/* Real-Time 5-Stage Pipeline Tracker */}
            <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs">
              <div className="mb-4 flex items-center justify-between">
                <h2 className="text-sm font-semibold text-slate-900">Live Pipeline Execution</h2>
                <div className="flex items-center gap-3 text-[11px] text-slate-500">
                  <span className="inline-flex items-center gap-1">
                    <Sparkles className="h-3 w-3 text-violet-600" /> AI Stage
                  </span>
                  <span className="inline-flex items-center gap-1">
                    <Cpu className="h-3 w-3 text-sky-600" /> Deterministic Code
                  </span>
                </div>
              </div>

              <div className="space-y-2.5">
                {stages.map((s) => {
                  const icon =
                    s.status === 'RUNNING' ? (
                      <Loader2 className="h-4 w-4 animate-spin text-indigo-600" />
                    ) : s.status === 'PASSED' ? (
                      <CheckCircle2 className="h-4 w-4 text-emerald-600" />
                    ) : s.status === 'WARN' ? (
                      <AlertTriangle className="h-4 w-4 text-amber-500" />
                    ) : s.status === 'FAILED' ? (
                      <XCircle className="h-4 w-4 text-rose-600" />
                    ) : (
                      <span className="h-2.5 w-2.5 rounded-full bg-slate-300" />
                    );

                  return (
                    <div
                      key={s.stage}
                      className={`flex flex-wrap items-center justify-between gap-3 rounded-lg border px-4 py-3 transition ${
                        s.status === 'RUNNING'
                          ? 'border-indigo-300 bg-indigo-50/40'
                          : 'border-slate-100 bg-slate-50/50'
                      }`}
                    >
                      <div className="flex items-center gap-3">
                        <div className="flex h-6 w-6 items-center justify-center">{icon}</div>
                        <div>
                          <div className="flex items-center gap-2">
                            <span className="text-xs font-bold text-slate-400">0{s.stage}</span>
                            <span className="text-sm font-semibold text-slate-900">{s.name}</span>
                            <span
                              className={`inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[10px] font-semibold ${
                                s.engine === 'AI'
                                  ? 'bg-violet-50 text-violet-700'
                                  : 'bg-sky-50 text-sky-700'
                              }`}
                            >
                              {s.engine === 'AI' ? <Sparkles className="h-2.5 w-2.5" /> : <Cpu className="h-2.5 w-2.5" />}
                              {s.engine}
                            </span>
                          </div>
                          <p className="mt-0.5 text-xs text-slate-600">{s.summary}</p>
                        </div>
                      </div>
                      {s.ms > 0 && <span className="font-mono text-xs text-slate-400">{s.ms} ms</span>}
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Completed Run Audit Panel */}
            {currentRun && <AuditPanel run={currentRun} />}
          </div>
        )}

        {/* TAB 2: RUN HISTORY DASHBOARD */}
        {tab === 'history' && (
          <div className="space-y-5">
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              {[
                { label: 'Total Processed', val: stats.total, color: 'text-slate-900' },
                { label: 'Approved', val: stats.approved, color: 'text-emerald-700' },
                { label: 'Needs Review', val: stats.review, color: 'text-amber-700' },
                { label: 'Rejected', val: stats.rejected, color: 'text-rose-700' },
              ].map((k) => (
                <div key={k.label} className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs">
                  <div className="text-xs text-slate-500">{k.label}</div>
                  <div className={`mt-1 text-2xl font-bold tabular-nums ${k.color}`}>{k.val}</div>
                </div>
              ))}
            </div>

            {/* Filters */}
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap gap-1.5">
                {(['ALL', 'APPROVED', 'NEEDS_REVIEW', 'REJECTED'] as const).map((d) => (
                  <button
                    key={d}
                    onClick={() => setFilterDecision(d)}
                    className={`rounded-lg px-3 py-1.5 text-xs font-medium transition ${
                      filterDecision === d
                        ? 'bg-slate-900 text-white'
                        : 'border border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                    }`}
                  >
                    {d.replace('_', ' ')}
                  </button>
                ))}
              </div>
              <div className="relative">
                <Search className="pointer-events-none absolute top-2 left-2.5 h-3.5 w-3.5 text-slate-400" />
                <input
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="Filter vendor, invoice #, PO..."
                  className="rounded-lg border border-slate-200 bg-white py-1.5 pr-3 pl-8 text-xs focus:border-slate-400 focus:outline-none"
                />
              </div>
            </div>

            {/* Runs Table */}
            <div className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xs">
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-slate-200 bg-slate-50 text-slate-500">
                    <tr>
                      <th className="px-4 py-3 font-semibold">Run / File</th>
                      <th className="px-4 py-3 font-semibold">Vendor</th>
                      <th className="px-4 py-3 font-semibold">Invoice #</th>
                      <th className="px-4 py-3 font-semibold">PO Match</th>
                      <th className="px-4 py-3 text-right font-semibold">Amount</th>
                      <th className="px-4 py-3 font-semibold">Decision</th>
                      <th className="px-4 py-3 text-right font-semibold">Latency</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {filteredRuns.length === 0 ? (
                      <tr>
                        <td colSpan={7} className="px-4 py-8 text-center text-slate-400">
                          No runs yet. Upload a PDF in Live Run to see audit history here.
                        </td>
                      </tr>
                    ) : (
                      filteredRuns.map((r) => (
                        <tr
                          key={r.id}
                          onClick={() => setSelectedRun(r)}
                          className={`cursor-pointer transition hover:bg-slate-50 ${
                            selectedRun?.id === r.id ? 'bg-indigo-50/50' : ''
                          }`}
                        >
                          <td className="px-4 py-3">
                            <div className="font-semibold text-slate-900">{r.fileName}</div>
                            <div className="font-mono text-[11px] text-slate-400">{r.id}</div>
                          </td>
                          <td className="px-4 py-3 text-slate-700">{r.extraction?.vendorName || '—'}</td>
                          <td className="px-4 py-3 font-mono text-slate-700">{r.extraction?.invoiceNumber || 'Missing'}</td>
                          <td className="px-4 py-3 font-mono text-slate-700">
                            {r.poMatch.poNumber || '—'}{' '}
                            {r.poMatch.matchType === 'IMPLIED' && (
                              <span className="rounded bg-amber-50 px-1 text-[10px] text-amber-700">IMPLIED</span>
                            )}
                          </td>
                          <td className="px-4 py-3 text-right font-mono font-semibold text-slate-900">
                            {r.extraction?.totalAmount != null ? money(r.extraction.totalAmount) : '—'}
                          </td>
                          <td className="px-4 py-3">
                            <DecisionBadge decision={r.decision} />
                          </td>
                          <td className="px-4 py-3 text-right font-mono text-slate-500">{(r.totalMs / 1000).toFixed(1)}s</td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>

            {selectedRun && (
              <div className="pt-2">
                <div className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-500">
                  Audit Drill-Down: {selectedRun.id}
                </div>
                <AuditPanel run={selectedRun} />
              </div>
            )}
          </div>
        )}

        {/* TAB 3: LIVE PO & VENDOR LEDGER + ASSUMPTIONS */}
        {tab === 'ledger' && (
          <div className="space-y-6">
            <div className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xs">
              <div className="border-b border-slate-200 px-5 py-3.5">
                <h2 className="text-sm font-semibold text-slate-900">Live Purchase Orders (Procurement Ledger)</h2>
                <p className="text-xs text-slate-500">Remaining balances deduct atomically only on APPROVED invoices.</p>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-slate-200 bg-slate-50 text-slate-500">
                    <tr>
                      <th className="px-4 py-3 font-semibold">PO Number</th>
                      <th className="px-4 py-3 font-semibold">Vendor</th>
                      <th className="px-4 py-3 font-semibold">Description</th>
                      <th className="px-4 py-3 font-semibold">Split PO</th>
                      <th className="px-4 py-3 text-right font-semibold">PO Total</th>
                      <th className="px-4 py-3 text-right font-semibold">Remaining</th>
                      <th className="px-4 py-3 font-semibold">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {pos.map((po) => {
                      const pct = po.totalAmount > 0 ? Math.round((po.remainingAmount / po.totalAmount) * 100) : 0;
                      const stStyle =
                        po.status === 'OPEN'
                          ? 'bg-emerald-50 text-emerald-700'
                          : po.status === 'PARTIAL'
                            ? 'bg-sky-50 text-sky-700'
                            : 'bg-slate-100 text-slate-600';
                      return (
                        <tr key={po.poNumber}>
                          <td className="px-4 py-3 font-mono font-semibold text-slate-900">{po.poNumber}</td>
                          <td className="px-4 py-3 text-slate-700">{po.vendorName}</td>
                          <td className="px-4 py-3 text-slate-600">{po.description}</td>
                          <td className="px-4 py-3">{po.allowSplit ? 'Yes' : 'No'}</td>
                          <td className="px-4 py-3 text-right font-mono text-slate-700">{money(po.totalAmount)}</td>
                          <td className="px-4 py-3 text-right">
                            <div className="font-mono font-bold text-slate-900">{money(po.remainingAmount)}</div>
                            <div className="mt-1 ml-auto h-1.5 w-24 overflow-hidden rounded-full bg-slate-100">
                              <div className="h-full bg-indigo-500" style={{ width: `${pct}%` }} />
                            </div>
                          </td>
                          <td className="px-4 py-3">
                            <span className={`rounded px-2 py-0.5 text-[11px] font-semibold ${stStyle}`}>{po.status}</span>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>

            <div className="grid gap-5 lg:grid-cols-2">
              {/* Approved Vendors */}
              <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs">
                <h3 className="mb-3 text-sm font-semibold text-slate-900">Approved Vendor Registry</h3>
                <div className="divide-y divide-slate-100 text-xs">
                  {vendors.map((v) => (
                    <div key={v.id} className="flex items-center justify-between py-2.5">
                      <div>
                        <div className="font-semibold text-slate-900">
                          {v.name} <span className="font-mono font-normal text-slate-400">({v.id})</span>
                        </div>
                        <div className="text-slate-500">
                          Tax ID: {v.taxId} · Aliases: {v.aliases.join(', ')}
                        </div>
                      </div>
                      <span className="rounded bg-emerald-50 px-2 py-0.5 font-semibold text-emerald-700">APPROVED</span>
                    </div>
                  ))}
                </div>
              </div>

              {/* Explicit Business Assumptions */}
              <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs">
                <h3 className="mb-3 text-sm font-semibold text-slate-900">Active Policy & Business Assumptions</h3>
                <ul className="space-y-2 text-xs text-slate-600">
                  <li>
                    <strong className="text-slate-900">Overage Tolerance:</strong> Auto-approve overages within{' '}
                    <span className="font-mono">≤ 2%</span> AND <span className="font-mono">≤ $100</span> (flagged as WARN).
                  </li>
                  <li>
                    <strong className="text-slate-900">Auto-Approval Cap:</strong> Invoices above{' '}
                    <span className="font-mono">$50,000</span> route to <span className="font-mono">NEEDS_REVIEW</span>.
                  </li>
                  <li>
                    <strong className="text-slate-900">Duplicate Policy:</strong> Hard <span className="font-mono">REJECTED</span> on
                    identical PDF SHA-256 hash or matching <span className="font-mono">(vendor, invoice #)</span> against non-rejected runs.
                  </li>
                  <li>
                    <strong className="text-slate-900">Implied PO Matching:</strong> Allowed only when an approved vendor has
                    exactly one open PO in matching currency.
                  </li>
                  <li>
                    <strong className="text-slate-900">Confidence & Math Floor:</strong> Extraction confidence below{' '}
                    <span className="font-mono">80%</span> or <span className="font-mono">|subtotal + tax − total| &gt; $0.05</span>{' '}
                    escalates to human review.
                  </li>
                </ul>
              </div>
            </div>
          </div>
        )}
      </main>
    </div>
  );
}