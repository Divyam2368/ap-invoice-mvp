import { GoogleGenAI, Type } from '@google/genai';
import type { Decision, InvoiceExtraction, PoMatchInfo, RuleResult } from '@/types/ap';

const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY! });
const MODEL = process.env.GEMINI_MODEL || 'gemini-3.5-flash-lite';
// Add helper near the top of src/lib/gemini.ts
const withTimeout = <T,>(p: Promise<T>, ms: number) =>
  Promise.race([p, new Promise<never>((_, rej) => setTimeout(() => rej(new Error('timeout')), ms))]);
const extractionSchema = {
  type: Type.OBJECT,
  properties: {
    vendorName: { type: Type.STRING, nullable: true },
    invoiceNumber: { type: Type.STRING, nullable: true },
    invoiceDate: { type: Type.STRING, nullable: true, description: 'ISO YYYY-MM-DD if present' },
    poReference: { type: Type.STRING, nullable: true, description: 'Explicit PO code only, null if absent' },
    currency: { type: Type.STRING, description: '3-letter ISO currency code, default USD' },
    subtotal: { type: Type.NUMBER, nullable: true },
    taxAmount: { type: Type.NUMBER, nullable: true },
    taxIncluded: { type: Type.BOOLEAN },
    totalAmount: { type: Type.NUMBER, nullable: true },
    isScanned: { type: Type.BOOLEAN, description: 'True if PDF looks scanned, rasterized, skewed, or stamped' },
    lineItems: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          desc: { type: Type.STRING },
          qty: { type: Type.NUMBER, nullable: true },
          unitPrice: { type: Type.NUMBER, nullable: true },
          amount: { type: Type.NUMBER },
        },
        required: ['desc', 'amount'],
      },
    },
    confidence: {
      type: Type.OBJECT,
      properties: {
        overall: { type: Type.NUMBER },
        vendor: { type: Type.NUMBER },
        invoiceNumber: { type: Type.NUMBER },
        totalAmount: { type: Type.NUMBER },
      },
      required: ['overall', 'vendor', 'invoiceNumber', 'totalAmount'],
    },
    notes: { type: Type.ARRAY, items: { type: Type.STRING } },
  },
  required: ['currency', 'taxIncluded', 'isScanned', 'lineItems', 'confidence', 'notes'],
};

export async function extractInvoiceFromPdf(pdfBuf: Buffer): Promise<InvoiceExtraction> {
  const prompt = [
    'Extract structured Accounts Payable invoice fields from this PDF.',
    'Rules:',
    '- Return null for any field genuinely missing on the document. NEVER fabricate an invoice number or PO reference.',
    '- Do NOT auto-correct arithmetic errors: extract subtotal, taxAmount, and totalAmount verbatim as printed.',
    '- Set taxIncluded=true if tax is embedded/included in line items or marked "Included", else false.',
    '- Set isScanned=true if the document appears rasterized, tilted, grayscale-scanned, or stamped.',
    '- Provide calibrated 0.0-1.0 confidence scores (lower if blurry, missing, or ambiguous).',
  ].join('\n');

  const res = await ai.models.generateContent({
    model: MODEL,
    contents: [
      {
        role: 'user',
        parts: [
          { inlineData: { mimeType: 'application/pdf', data: pdfBuf.toString('base64') } },
          { text: prompt },
        ],
      },
    ],
  config: {
  maxOutputTokens: 1500,
  responseMimeType: 'application/json',
  responseSchema: extractionSchema,
},
  });

  const raw = JSON.parse(res.text || '{}');
  return {
    vendorName: raw.vendorName ?? null,
    invoiceNumber: raw.invoiceNumber ?? null,
    invoiceDate: raw.invoiceDate ?? null,
    poReference: raw.poReference ?? null,
    currency: (raw.currency || 'USD').toUpperCase(),
    subtotal: typeof raw.subtotal === 'number' ? raw.subtotal : null,
    taxAmount: typeof raw.taxAmount === 'number' ? raw.taxAmount : null,
    taxIncluded: Boolean(raw.taxIncluded),
    totalAmount: typeof raw.totalAmount === 'number' ? raw.totalAmount : null,
    lineItems: Array.isArray(raw.lineItems) ? raw.lineItems : [],
    isScanned: Boolean(raw.isScanned),
    confidence: {
      overall: Number(raw.confidence?.overall ?? 0.5),
      vendor: Number(raw.confidence?.vendor ?? 0.5),
      invoiceNumber: Number(raw.confidence?.invoiceNumber ?? 0),
      totalAmount: Number(raw.confidence?.totalAmount ?? 0.5),
    },
    notes: Array.isArray(raw.notes) ? raw.notes : [],
  };
}
export async function generateBuyerSummary(ctx: {
  decision: Decision;
  extraction: InvoiceExtraction;
  poMatch: PoMatchInfo;
  rules: RuleResult[];
}): Promise<string> {
  const issues = ctx.rules.filter((r) => r.status !== 'PASS').map((r) => r.message);
  const inv = ctx.extraction.invoiceNumber || 'Unnumbered invoice';
  const vendor = ctx.extraction.vendorName || 'Unknown vendor';
  const amt = ctx.extraction.totalAmount != null ? `$${ctx.extraction.totalAmount.toLocaleString()}` : 'unknown amount';
  const nextAction =
    ctx.decision === 'APPROVED'
      ? 'Ready for scheduled payment.'
      : ctx.decision === 'NEEDS_REVIEW'
        ? 'Payment held pending AP analyst review.'
        : 'Blocked from payment; notify vendor or AP lead.';

  const fallback = `${inv} from ${vendor} (${amt}) is ${ctx.decision.replace('_', ' ')}. ${
    issues.length ? issues.slice(0, 2).join(' ') : 'All vendor, PO, math, and duplicate checks passed.'
  } ${nextAction}`;

  try {
    const res = await withTimeout(
      ai.models.generateContent({
        model: MODEL,
        contents: [
          {
            role: 'user',
            parts: [
              {
                text: `Write a crisp 2-3 sentence plain-English explanation for a non-technical AP Finance Manager explaining the invoice decision below.
Use ONLY the exact numbers, PO codes, and rule outcomes provided. Do not recalculate or invent facts. State the next action clearly.

DATA:
${JSON.stringify(ctx)}`,
              },
            ],
          },
        ],
      config: {
  maxOutputTokens: 250,
},
      }),
      8000
    );
    return res.text?.trim() || fallback;
  } catch {
    return fallback;
  }
}