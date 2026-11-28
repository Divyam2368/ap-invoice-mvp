import fs from 'node:fs/promises';
import path from 'node:path';
import { PDFDocument, StandardFonts, rgb } from 'pdf-lib';
import sharp from 'sharp';

const OUT_DIR = path.join(process.cwd(), 'sample-invoices');

interface InvoiceSpec {
  file: string;
  vendor: string;
  vendorSub: string;
  invoiceNo?: string;
  date: string;
  poRef?: string;
  memo?: string;
  items: { desc: string; qty?: number; unit?: number; amount: number }[];
  subtotal: number;
  taxLabel: string;
  taxAmount?: number;
  total: number;
  accent: [number, number, number];
}

const fmt = (n: number) => `$${n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

async function makeDigitalPdf(spec: InvoiceSpec) {
  const doc = await PDFDocument.create();
  const page = doc.addPage([612, 792]);
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const [r, g, b] = spec.accent;

  // Header band
  page.drawRectangle({ x: 0, y: 710, width: 612, height: 82, color: rgb(r, g, b) });
  page.drawText(spec.vendor, { x: 45, y: 752, size: 20, font: bold, color: rgb(1, 1, 1) });
  page.drawText(spec.vendorSub, { x: 45, y: 730, size: 10, font, color: rgb(0.9, 0.92, 0.96) });
  page.drawText('INVOICE', { x: 470, y: 745, size: 22, font: bold, color: rgb(1, 1, 1) });

  // Metadata
  let y = 675;
  const meta: [string, string][] = [
    ['Bill To:', 'Acme Mid-Market Corp (Accounts Payable)'],
    ['Invoice Date:', spec.date],
    ...(spec.invoiceNo ? [['Invoice #:', spec.invoiceNo] as [string, string]] : []),
    ...(spec.poRef ? [['PO Reference:', spec.poRef] as [string, string]] : []),
  ];
  for (const [k, v] of meta) {
    page.drawText(k, { x: 45, y, size: 10, font: bold, color: rgb(0.25, 0.25, 0.25) });
    page.drawText(v, { x: 145, y, size: 10, font, color: rgb(0.1, 0.1, 0.1) });
    y -= 18;
  }

  // Table header
  y -= 16;
  page.drawRectangle({ x: 45, y: y - 6, width: 522, height: 22, color: rgb(0.94, 0.95, 0.97) });
  page.drawText('Description', { x: 52, y, size: 10, font: bold });
  page.drawText('Qty', { x: 345, y, size: 10, font: bold });
  page.drawText('Unit Price', { x: 405, y, size: 10, font: bold });
  page.drawText('Amount', { x: 495, y, size: 10, font: bold });
  y -= 26;

  // Line items
  for (const it of spec.items) {
    page.drawText(it.desc, { x: 52, y, size: 10, font });
    page.drawText(it.qty != null ? String(it.qty) : '-', { x: 348, y, size: 10, font });
    page.drawText(it.unit != null ? fmt(it.unit) : '-', { x: 405, y, size: 10, font });
    page.drawText(fmt(it.amount), { x: 495, y, size: 10, font });
    y -= 20;
  }

  // Totals
  y -= 18;
  page.drawLine({ start: { x: 340, y: y + 12 }, end: { x: 567, y: y + 12 }, thickness: 0.75, color: rgb(0.75, 0.75, 0.75) });
  page.drawText('Subtotal:', { x: 375, y, size: 10, font: bold });
  page.drawText(fmt(spec.subtotal), { x: 495, y, size: 10, font });
  y -= 18;
  page.drawText(spec.taxLabel, { x: 375, y, size: 10, font: bold });
  page.drawText(spec.taxAmount != null ? fmt(spec.taxAmount) : 'Included', { x: 495, y, size: 10, font });
  y -= 24;
  page.drawRectangle({ x: 365, y: y - 6, width: 202, height: 24, color: rgb(0.95, 0.96, 0.98) });
  page.drawText('TOTAL DUE (USD):', { x: 375, y, size: 11, font: bold });
  page.drawText(fmt(spec.total), { x: 490, y, size: 11, font: bold, color: rgb(r, g, b) });

  if (spec.memo) {
    page.drawText(`Notes: ${spec.memo}`, { x: 45, y: y - 48, size: 9, font, color: rgb(0.35, 0.35, 0.35) });
  }

  await fs.writeFile(path.join(OUT_DIR, spec.file), await doc.save());
}

// Rasterized, skewed, compressed scan (ZERO selectable text in PDF)
async function makeScannedBrightOfficePdf() {
  const svg = `
  <svg width="1224" height="1584" xmlns="http://www.w3.org/2000/svg">
    <rect width="1224" height="1584" fill="#f5f3ec"/>
    <rect x="65" y="65" width="1094" height="1454" fill="none" stroke="#c8c4b8" stroke-width="2"/>
    <text x="100" y="155" font-family="Arial, Helvetica, sans-serif" font-size="42" font-weight="bold" fill="#222">BrightOffice Supply Co.</text>
    <text x="100" y="195" font-family="Arial, Helvetica, sans-serif" font-size="20" fill="#444">412 Commerce Way, Chicago, IL | Tax ID: US-37-5501924</text>
    <text x="875" y="155" font-family="Arial, Helvetica, sans-serif" font-size="40" font-weight="bold" fill="#333">INVOICE</text>

    <rect x="820" y="215" width="280" height="68" rx="6" fill="none" stroke="#555" stroke-width="3" transform="rotate(-4 960 249)"/>
    <text x="850" y="258" font-family="Courier New, monospace" font-size="24" font-weight="bold" fill="#555" transform="rotate(-4 960 249)">SCANNED COPY</text>

    <line x1="100" y1="240" x2="780" y2="240" stroke="#444" stroke-width="2"/>
    <text x="100" y="295" font-family="Arial, Helvetica, sans-serif" font-size="22" fill="#222">Bill To: Acme Mid-Market Corp - Accounts Payable</text>
    <text x="100" y="335" font-family="Arial, Helvetica, sans-serif" font-size="22" fill="#222">Invoice Number: BOS-7721</text>
    <text x="100" y="375" font-family="Arial, Helvetica, sans-serif" font-size="22" fill="#222">Invoice Date: 2026-11-21</text>
    <text x="100" y="415" font-family="Arial, Helvetica, sans-serif" font-size="20" fill="#444">Project Ref: Q4 Ergonomic Workstations &amp; Office Bundle Delivery</text>

    <rect x="100" y="475" width="1024" height="48" fill="#e2dfd5"/>
    <text x="120" y="507" font-family="Arial, Helvetica, sans-serif" font-size="22" font-weight="bold" fill="#222">Bundled Line Item</text>
    <text x="940" y="507" font-family="Arial, Helvetica, sans-serif" font-size="22" font-weight="bold" fill="#222">Amount (USD)</text>

    <text x="120" y="575" font-family="Arial, Helvetica, sans-serif" font-size="22" fill="#222">Ergonomic Workstations &amp; Desk Bundle (Lot of 8, incl. freight)</text>
    <text x="955" y="575" font-family="Arial, Helvetica, sans-serif" font-size="22" fill="#222">$3,748.00</text>
    <line x1="100" y1="615" x2="1124" y2="615" stroke="#bbb" stroke-width="1.5"/>

    <text x="720" y="685" font-family="Arial, Helvetica, sans-serif" font-size="23" font-weight="bold" fill="#222">Subtotal:</text>
    <text x="955" y="685" font-family="Arial, Helvetica, sans-serif" font-size="23" fill="#222">$3,748.00</text>
    <text x="720" y="730" font-family="Arial, Helvetica, sans-serif" font-size="23" font-weight="bold" fill="#222">Sales Tax (8%):</text>
    <text x="970" y="730" font-family="Arial, Helvetica, sans-serif" font-size="23" fill="#222">$300.00</text>
    <line x1="710" y1="758" x2="1124" y2="758" stroke="#333" stroke-width="2.5"/>
    <text x="720" y="805" font-family="Arial, Helvetica, sans-serif" font-size="28" font-weight="bold" fill="#111">TOTAL DUE:</text>
    <text x="940" y="805" font-family="Arial, Helvetica, sans-serif" font-size="28" font-weight="bold" fill="#111">$4,048.00</text>

    <text x="100" y="940" font-family="Arial, Helvetica, sans-serif" font-size="19" fill="#555">Payment Terms: Net 30. Minor freight adjustment included per delivery receipt.</text>
  </svg>`;

  const jpgBuf = await sharp(Buffer.from(svg))
    .rotate(1.4, { background: '#e7e4dc' })
    .grayscale()
    .blur(0.45)
    .jpeg({ quality: 65 })
    .toBuffer();

  const doc = await PDFDocument.create();
  const img = await doc.embedJpg(jpgBuf);
  const page = doc.addPage([612, 792]);
  page.drawImage(img, { x: 0, y: 0, width: 612, height: 792 });
  await fs.writeFile(path.join(OUT_DIR, '04_brightoffice_scanned_tolerance.pdf'), await doc.save());
}

async function main() {
  await fs.mkdir(OUT_DIR, { recursive: true });

  const specs: InvoiceSpec[] = [
    {
      file: '01_apex_happy_path.pdf',
      vendor: 'Apex Cloud Corp',
      vendorSub: '500 Cloud Blvd, Seattle, WA | Tax ID: US-84-2291041',
      invoiceNo: 'INV-APX-8801',
      date: '2026-11-18',
      poRef: 'PO-2026-101',
      items: [
        { desc: 'Dedicated Kubernetes Cluster (Annual Subscription)', qty: 1, unit: 7200, amount: 7200 },
        { desc: 'Managed PostgreSQL & Automated Backups', qty: 2, unit: 1000, amount: 2000 },
      ],
      subtotal: 9200,
      taxLabel: 'Tax (Separated):',
      taxAmount: 800,
      total: 10000,
      accent: [0.12, 0.28, 0.56],
    },
    {
      file: '02_vertex_split_1.pdf',
      vendor: 'Vertex Consulting LLC',
      vendorSub: '880 Market St, San Francisco, CA | Tax ID: US-91-7740218',
      invoiceNo: 'VTX-2026-401',
      date: '2026-11-10',
      poRef: 'PO-2026-102',
      items: [
        { desc: 'Milestone 1: ERP Discovery & Schema Migration (Tax Embedded)', qty: 1, unit: 12000, amount: 12000 },
      ],
      subtotal: 12000,
      taxLabel: 'Tax:',
      total: 12000,
      memo: 'Partial billing 1 of 2 against PO-2026-102.',
      accent: [0.09, 0.42, 0.36],
    },
    {
      file: '03_vertex_split_2_overbill.pdf',
      vendor: 'Vertex Consulting LLC',
      vendorSub: '880 Market St, San Francisco, CA | Tax ID: US-91-7740218',
      invoiceNo: 'VTX-2026-402',
      date: '2026-11-24',
      poRef: 'PO-2026-102',
      items: [
        { desc: 'Milestone 2: Production Cutover & Rollout', qty: 1, unit: 8000, amount: 8000 },
        { desc: 'Additional Weekend Overtime Surcharge', qty: 1, unit: 1500, amount: 1500 },
      ],
      subtotal: 9500,
      taxLabel: 'Tax:',
      total: 9500,
      memo: 'Final billing 2 of 2 against PO-2026-102.',
      accent: [0.09, 0.42, 0.36],
    },
    {
      file: '05_apex_duplicate_reformatted.pdf',
      vendor: 'Apex Cloud',
      vendorSub: 'Billing Remittance Re-Issue | Seattle, WA',
      invoiceNo: 'INV-APX-8801',
      date: '2026-11-18',
      poRef: 'PO-2026-101',
      items: [
        { desc: 'Annual Cloud Infrastructure Hosting Package (Bundled)', amount: 9200 },
      ],
      subtotal: 9200,
      taxLabel: 'Sales Tax:',
      taxAmount: 800,
      total: 10000,
      memo: 'Re-sent copy per email follow-up.',
      accent: [0.22, 0.24, 0.32],
    },
    {
      file: '06_shadowtech_unapproved_broken.pdf',
      vendor: 'ShadowTech Solutions Inc.',
      vendorSub: 'PO Box 404, Wilmington, DE',
      // invoiceNo intentionally omitted
      date: '2026-11-25',
      poRef: 'PO-2026-999',
      items: [
        { desc: 'Emergency Infrastructure Retainer', qty: 1, unit: 3000, amount: 3000 },
      ],
      subtotal: 3000,
      taxLabel: 'Tax (10%):',
      taxAmount: 300,
      total: 3800, // Intentional $500 arithmetic discrepancy
      memo: 'Wire payment urgently upon receipt.',
      accent: [0.55, 0.14, 0.14],
    },
  ];

  for (const s of specs) await makeDigitalPdf(s);
  await makeScannedBrightOfficePdf();
  console.log(`Generated 6 test PDFs in ${OUT_DIR}`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});