export type Decision = 'APPROVED' | 'NEEDS_REVIEW' | 'REJECTED';
export type StageStatus = 'PENDING' | 'RUNNING' | 'PASSED' | 'WARN' | 'FAILED';

export interface Vendor {
  id: string;
  name: string;
  aliases: string[];
  taxId: string;
  approved: boolean;
}

export interface PurchaseOrder {
  poNumber: string;
  vendorId: string;
  description: string;
  currency: string;
  totalAmount: number;
  remainingAmount: number;
  allowSplit: boolean;
  status: 'OPEN' | 'PARTIAL' | 'CLOSED';
}

export interface LineItem {
  desc: string;
  qty: number | null;
  unitPrice: number | null;
  amount: number;
}

export interface InvoiceExtraction {
  vendorName: string | null;
  invoiceNumber: string | null;
  invoiceDate: string | null;
  poReference: string | null;
  currency: string;
  subtotal: number | null;
  taxAmount: number | null;
  taxIncluded: boolean;
  totalAmount: number | null;
  lineItems: LineItem[];
  isScanned: boolean;
  confidence: {
    overall: number;
    vendor: number;
    invoiceNumber: number;
    totalAmount: number;
  };
  notes: string[];
}

export interface RuleResult {
  code:
    | 'DUPLICATE_CHECK'
    | 'APPROVED_VENDOR'
    | 'REQUIRED_FIELDS'
    | 'CONFIDENCE_CHECK'
    | 'INVOICE_MATH'
    | 'PO_MATCH'
    | 'AMOUNT_TOLERANCE'
    | 'AUTO_APPROVE_CAP';
  status: 'PASS' | 'WARN' | 'FAIL';
  severity: 'INFO' | 'REVIEW' | 'REJECT';
  message: string;
  meta?: Record<string, unknown>;
}

export interface PoMatchInfo {
  matched: boolean;
  matchType: 'EXPLICIT' | 'IMPLIED' | 'NONE';
  poNumber: string | null;
  poTotal: number | null;
  remainingBefore: number | null;
  remainingAfter: number | null;
  varianceAmount: number | null;
  variancePct: number | null;
}

export interface StageEvent {
  stage: 1 | 2 | 3 | 4 | 5;
  name: string;
  engine: 'AI' | 'DETERMINISTIC';
  status: StageStatus;
  ms: number;
  summary: string;
  data?: unknown;
}

export interface RunResult {
  id: string;
  createdAt: string;
  fileName: string;
  fileHash: string;
  decision: Decision;
  summary: string;
  extraction: InvoiceExtraction | null;
  poMatch: PoMatchInfo;
  rules: RuleResult[];
  stages: StageEvent[];
  totalMs: number;
}