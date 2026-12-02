# AP Invoice Autopilot

[![Live App](https://img.shields.io/badge/Live_App-Vercel-000000?style=flat&logo=vercel)](https://ap-invoice-mvp.vercel.app)
[![Demo Video](https://img.shields.io/badge/Demo_Video-4%3A52_Unedited-4285F4?style=flat&logo=googledrive)](https://drive.google.com/file/d/1GGWadj0tRqQzEA5J3VlYumpawWeNd2wH/view?usp=drive_link)
[![Next.js](https://img.shields.io/badge/Next.js-App_Router-black?style=flat&logo=next.js)](https://nextjs.org/)
[![TypeScript](https://img.shields.io/badge/TypeScript-5-3178C6?style=flat&logo=typescript)](https://www.typescriptlang.org/)
[![PostgreSQL](https://img.shields.io/badge/Neon-Postgres-00E599?style=flat&logo=postgresql&logoColor=black)](https://neon.tech/)
[![Gemini](https://img.shields.io/badge/Gemini-3.5_Flash_Lite-8E75B2?style=flat&logo=googlegemini)](https://ai.google.dev/)

End-to-end Accounts Payable (AP) invoice processing MVP that transforms messy digital and scanned vendor PDFs into auditable payment decisions (`APPROVED`, `NEEDS_REVIEW`, or `REJECTED`) with live SSE stage streaming and atomic Purchase Order ledger updates.

* **Live Deployment:** [https://ap-invoice-mvp.vercel.app](https://ap-invoice-mvp.vercel.app)
* **Unedited Walkthrough Video (4:52):** [Watch on Google Drive](https://drive.google.com/file/d/1GGWadj0tRqQzEA5J3VlYumpawWeNd2wH/view?usp=drive_link)
* **Synthetic Test PDFs:** [`/sample-invoices`](./sample-invoices) (6 ready-to-upload scenarios)

> **Note for Reviewers:** The live Dashboard is pre-populated with all 6 test scenarios (`3 Approved · 1 Needs Review · 2 Rejected`). Click any row to inspect the full rule audit trail and raw JSON, or click **Reset Demo DB** in the top-right corner to restore the seeded PO ledger and run PDFs fresh.

---

## Architecture: Strict AI vs. Deterministic Split

Financial controls should never depend on probabilistic LLM outputs. AP Invoice Autopilot enforces a strict boundary across a 5-stage pipeline streamed live via Server-Sent Events (SSE):

* **AI (`gemini-3.5-flash-lite`)** handles **unstructured perception & explanation only** — multimodal PDF/OCR extraction (Stage 2) and plain-English buyer summaries grounded strictly in verified outputs (Stage 5).
* **Deterministic TypeScript + Postgres** owns **100% of financial decisions** — SHA-256 fingerprinting, vendor alias normalization, PO lookup, arithmetic checks, cumulative split-PO balances, tolerance caps, and duplicate blocking.

```text
Vendor PDF Upload
       │
       ▼
┌──────────────────────────────────────────────────────────────────────┐
│ Stage 1 · Ingestion & Fingerprinting                [DETERMINISTIC] │
│ Validate PDF payload & compute SHA-256 file hash                     │
└──────────────────────────────────┬───────────────────────────────────┘
                                   ▼
┌──────────────────────────────────────────────────────────────────────┐
│ Stage 2 · Multimodal PDF Extraction                            [AI] │
│ Native PDF vision + structured JSON schema (digital & scanned OCR)   │
└──────────────────────────────────┬───────────────────────────────────┘
                                   ▼
┌──────────────────────────────────────────────────────────────────────┐
│ Stage 3 · Vendor & PO Lookup                        [DETERMINISTIC] │
│ Approved vendor allowlist, alias normalization, explicit/implied PO  │
└──────────────────────────────────┬───────────────────────────────────┘
                                   ▼
┌──────────────────────────────────────────────────────────────────────┐
│ Stage 4 · Validation & Fraud Engine                 [DETERMINISTIC] │
│ Duplicate check, math check, split-PO balance, tolerance & cap rules │
└──────────────────────────────────┬───────────────────────────────────┘
                                   ▼
┌──────────────────────────────────────────────────────────────────────┐
│ Stage 5 · Audit Summary & Ledger Commit         [AI + ATOMIC SQL]   │
│ Grounded AP buyer brief (8s timeout + fallback) & PO balance commit  │
└──────────────────────────────────────────────────────────────────────┘
```

---

## Business Assumptions & Policy Controls

All financial rules are explicit, auditable, and configurable without touching model prompts:

| Control | Policy Rule | Behavior on Trigger |
| :--- | :--- | :--- |
| **Overage Tolerance** | `<= 2%` **AND** `<= $100` above PO remaining balance | Auto-`APPROVED` with `WARN` audit flag; exceeds either limit → `NEEDS_REVIEW` |
| **Auto-Approval Cap** | `$50,000` maximum invoice total | Above `$50,000` escalates to `NEEDS_REVIEW` for manager sign-off |
| **Duplicate Blocking** | Exact SHA-256 file hash **OR** `(normalized vendor, invoice #)` | Hard `REJECTED` with direct reference to the original Run ID |
| **Vendor Allowlist** | Must match an approved vendor or registered alias | Unapproved vendor → Hard `REJECTED` |
| **Implied PO Match** | Used when no PO # is printed on the invoice | Links only if vendor has **exactly 1 open PO** in matching currency; `>1` open POs escalate to `NEEDS_REVIEW` |
| **Extraction Confidence** | `>= 80%` confidence floor | Below `80%` escalates to `NEEDS_REVIEW` |
| **Split-PO Accounting** | Cumulative remaining balance tracked in Postgres | Deducted atomically only on `APPROVED`; remains frozen on `NEEDS_REVIEW` / `REJECTED` |

---

## Test Suite (`/sample-invoices`)

All 6 synthetic PDFs are included in [`sample-invoices/`](./sample-invoices) (generated via `pdf-lib` and `sharp` for realistic scanned-image distortion):

| # | File | Scenario Tested | Expected Decision | Ledger Impact |
| :--- | :--- | :--- | :--- | :--- |
| **01** | `01_apex_happy_path.pdf` | Clean digital PDF, exact `$10,000` match to `PO-2026-101` | `APPROVED` | `PO-2026-101`: `$10,000 → $0` (`CLOSED`) |
| **02** | `02_vertex_split_1.pdf` | Split-PO Milestone 1 (`$12,000` with embedded tax on `$20k` PO) | `APPROVED` | `PO-2026-102`: `$20,000 → $8,000` (`PARTIAL`) |
| **03** | `03_vertex_split_2_overbill.pdf` | Split-PO Milestone 2 (`$9,500` exceeds remaining `$8,000` by `$1,500`) | `NEEDS_REVIEW` | `PO-2026-102` frozen at `$8,000` |
| **04** | `04_brightoffice_scanned_tolerance.pdf` | Tilted grayscale scanned image (no text layer), missing PO #, `+$48` (`+1.2%`) freight overage | `APPROVED` *(with WARNs)* | `PO-2026-103` implied match → `$0` (`CLOSED`) |
| **05** | `05_apex_duplicate_reformatted.pdf` | Reformatted duplicate of `INV-APX-8801` (new hash) using alias `"Apex Cloud"` | `REJECTED` | Blocked; links original Run ID |
| **06** | `06_shadowtech_unapproved_broken.pdf` | Unapproved vendor, missing invoice #, `$500` subtotal + tax math mismatch | `REJECTED` | Blocked on multiple hard fails |

---

## Tech Stack

* **Framework:** Next.js (App Router), React, TypeScript, Tailwind CSS
* **AI Layer:** Google GenAI SDK (`@google/genai`) with `gemini-3.5-flash-lite` structured JSON outputs
* **Database:** Neon Serverless PostgreSQL
* **Streaming & UI:** Server-Sent Events (SSE) for real-time 5-stage progress, Live Run view, Operations Dashboard (KPIs, filters, search, audit drill-down, raw JSON inspector), and PO Ledger view
* **Synthetic Document Generator:** `pdf-lib` + `sharp` (grayscale, rotation, and scan noise rendering)
* **Hosting:** Vercel

---

## Local Setup

### 1. Clone & Install
```bash
git clone [https://github.com/Divyam2368/ap-invoice-mvp.git](https://github.com/Divyam2368/ap-invoice-mvp.git)
cd ap-invoice-mvp
npm install
```

### 2. Configure Environment Variables
Create a `.env.local` file in the project root:

```env
GEMINI_API_KEY=your_google_ai_studio_api_key
DATABASE_URL=your_neon_postgres_pooled_connection_string
```

### 3. Generate Sample PDFs (Optional — already committed in `/sample-invoices`)
```bash
npx tsx scripts/gen-pdfs.ts
```

### 4. Run Locally
```bash
npm run dev
```

Open `http://localhost:3000`, click **Reset Demo DB** to initialize/seed the PostgreSQL tables, and upload any PDF from `sample-invoices/`.

---

## Production Hardening Roadmap

To scale this MVP from demo workloads to 5,000+ invoices/month in production:

1. **Async Ingestion & Queueing:** Replace synchronous uploads with an inbound AP email webhook (Postmark / AWS SES) writing PDFs to S3/GCS and enqueuing jobs in BullMQ/Redis for retries and LLM rate-limit smoothing.
2. **Concurrency-Safe Split-PO Locking:** Wrap PO deductions in PostgreSQL row-level transactions (`SELECT ... FOR UPDATE`) to eliminate race conditions when multiple invoices against the same PO arrive simultaneously.
3. **Human-in-the-Loop Resolution:** Add role-based one-click actions (`Approve with Audit Note` / `Reject & Notify Vendor`) on `NEEDS_REVIEW` records, with immutable reviewer timestamps.
4. **ERP & 3-Way Match Integration:** Sync approved payloads to NetSuite/SAP/QuickBooks and extend Stage 4 to validate Goods Receipt Notes (GRNs) alongside POs for physical inventory.
