import type { Decision, InvoiceExtraction, PoMatchInfo, PurchaseOrder, RuleResult, Vendor } from '@/types/ap';
import { normCode } from './matcher';

export const TOLERANCE_PCT = 2.0;
export const TOLERANCE_ABS = 100.0;
export const AUTO_APPROVE_CAP = 50000.0;
export const MIN_CONFIDENCE = 0.8;

export interface PriorRunRef {
  id: string;
  fileHash: string;
  vendorId: string | null;
  invoiceNumber: string | null;
  decision: Decision;
}

export function evaluateRules(params: {
  fileHash: string;
  ext: InvoiceExtraction;
  vendor: Vendor | null;
  po: PurchaseOrder | null;
  poMatch: PoMatchInfo;
  matchNote: string;
  priorRuns: PriorRunRef[];
}): { rules: RuleResult[]; decision: Decision; poMatch: PoMatchInfo } {
  const { fileHash, ext, vendor, po, matchNote, priorRuns } = params;
  const rules: RuleResult[] = [];
  const poMatch: PoMatchInfo = { ...params.poMatch };

  // 1. Duplicate check (against prior non-rejected runs)
  const activeRuns = priorRuns.filter((r) => r.decision !== 'REJECTED');
  const invCode = normCode(ext.invoiceNumber);
  const dup = activeRuns.find(
    (r) =>
      r.fileHash === fileHash ||
      (vendor && invCode.length > 0 && r.vendorId === vendor.id && normCode(r.invoiceNumber) === invCode)
  );

  if (dup) {
    const reason = dup.fileHash === fileHash ? 'identical PDF file hash' : `same vendor + invoice # (${ext.invoiceNumber})`;
    rules.push({
      code: 'DUPLICATE_CHECK',
      status: 'FAIL',
      severity: 'REJECT',
      message: `Duplicate invoice detected (${reason}); already processed in run ${dup.id}.`,
      meta: { duplicateRunId: dup.id },
    });
  } else {
    rules.push({
      code: 'DUPLICATE_CHECK',
      status: 'PASS',
      severity: 'INFO',
      message: 'No prior matching file hash or (vendor, invoice #) found.',
    });
  }

  // 2. Approved vendor gate
  if (!vendor || !vendor.approved) {
    rules.push({
      code: 'APPROVED_VENDOR',
      status: 'FAIL',
      severity: 'REJECT',
      message: `Vendor "${ext.vendorName || 'Unknown'}" is not in the approved vendor registry.`,
    });
  } else {
    rules.push({
      code: 'APPROVED_VENDOR',
      status: 'PASS',
      severity: 'INFO',
      message: `Verified approved vendor: ${vendor.name} (${vendor.id}).`,
    });
  }

  // 3. Required critical fields
  const missing: string[] = [];
  if (!ext.vendorName) missing.push('vendorName');
  if (!ext.invoiceNumber) missing.push('invoiceNumber');
  if (!ext.invoiceDate) missing.push('invoiceDate');
  if (ext.totalAmount == null || ext.totalAmount <= 0) missing.push('totalAmount');

  if (missing.length > 0) {
    rules.push({
      code: 'REQUIRED_FIELDS',
      status: 'FAIL',
      severity: 'REVIEW',
      message: `Missing critical invoice field(s): ${missing.join(', ')}.`,
      meta: { missing },
    });
  } else {
    rules.push({
      code: 'REQUIRED_FIELDS',
      status: 'PASS',
      severity: 'INFO',
      message: 'All critical fields present (vendor, invoice #, date, total).',
    });
  }

  // 4. OCR / extraction confidence floor
  const minConf = Math.min(ext.confidence.overall, ext.confidence.totalAmount);
  if (minConf < MIN_CONFIDENCE) {
    rules.push({
      code: 'CONFIDENCE_CHECK',
      status: 'FAIL',
      severity: 'REVIEW',
      message: `Extraction confidence ${(minConf * 100).toFixed(0)}% is below the ${MIN_CONFIDENCE * 100}% auto-approval floor.`,
    });
  } else if (ext.isScanned) {
    rules.push({
      code: 'CONFIDENCE_CHECK',
      status: 'WARN',
      severity: 'INFO',
      message: `Scanned image PDF extracted via multimodal vision at ${(ext.confidence.overall * 100).toFixed(0)}% confidence.`,
    });
  } else {
    rules.push({
      code: 'CONFIDENCE_CHECK',
      status: 'PASS',
      severity: 'INFO',
      message: `Digital PDF extracted at ${(ext.confidence.overall * 100).toFixed(0)}% confidence.`,
    });
  }

  // 5. Internal invoice arithmetic check
  if (ext.subtotal != null && ext.taxAmount != null && !ext.taxIncluded && ext.totalAmount != null) {
    const expected = Number((ext.subtotal + ext.taxAmount).toFixed(2));
    const delta = Number((ext.totalAmount - expected).toFixed(2));
    if (Math.abs(delta) > 0.05) {
      rules.push({
        code: 'INVOICE_MATH',
        status: 'FAIL',
        severity: 'REVIEW',
        message: `Arithmetic mismatch: subtotal ($${ext.subtotal.toFixed(2)}) + tax ($${ext.taxAmount.toFixed(2)}) = $${expected.toFixed(2)}, but total printed is $${ext.totalAmount.toFixed(2)} (off by $${delta.toFixed(2)}).`,
      });
    } else {
      rules.push({
        code: 'INVOICE_MATH',
        status: 'PASS',
        severity: 'INFO',
        message: `Subtotal ($${ext.subtotal.toFixed(2)}) + tax ($${ext.taxAmount.toFixed(2)}) equals total ($${ext.totalAmount.toFixed(2)}).`,
      });
    }
  } else {
    rules.push({
      code: 'INVOICE_MATH',
      status: 'PASS',
      severity: 'INFO',
      message: ext.taxIncluded
        ? 'Tax is embedded in line totals; invoice total accepted as stated.'
        : 'No separated subtotal/tax discrepancy detected.',
    });
  }

  // 6. PO match & currency check
  if (!po || !poMatch.matched) {
    rules.push({
      code: 'PO_MATCH',
      status: 'FAIL',
      severity: 'REVIEW',
      message: matchNote,
    });
  } else if (po.currency !== ext.currency) {
    rules.push({
      code: 'PO_MATCH',
      status: 'FAIL',
      severity: 'REVIEW',
      message: `Currency mismatch: invoice is ${ext.currency}, but ${po.poNumber} is in ${po.currency}.`,
    });
  } else if (poMatch.matchType === 'IMPLIED') {
    rules.push({
      code: 'PO_MATCH',
      status: 'WARN',
      severity: 'INFO',
      message: matchNote,
    });
  } else {
    rules.push({
      code: 'PO_MATCH',
      status: 'PASS',
      severity: 'INFO',
      message: matchNote,
    });
  }

  // 7. PO remaining balance & tolerance check
  if (po && poMatch.matched && ext.totalAmount != null) {
    const rem = po.remainingAmount;
    const diff = Number((ext.totalAmount - rem).toFixed(2));
    const pct = rem > 0 ? Number(((diff / rem) * 100).toFixed(2)) : 100;
    poMatch.varianceAmount = diff;
    poMatch.variancePct = pct;

    if (Math.abs(diff) <= 0.01) {
      rules.push({
        code: 'AMOUNT_TOLERANCE',
        status: 'PASS',
        severity: 'INFO',
        message: `Invoice total ($${ext.totalAmount.toLocaleString()}) matches ${po.poNumber} remaining balance ($${rem.toLocaleString()}) exactly.`,
      });
    } else if (diff < -0.01) {
      if (po.allowSplit) {
        rules.push({
          code: 'AMOUNT_TOLERANCE',
          status: 'PASS',
          severity: 'INFO',
          message: `Partial split billing accepted: $${ext.totalAmount.toLocaleString()} against $${rem.toLocaleString()} remaining on ${po.poNumber}.`,
        });
      } else if (Math.abs(diff) <= TOLERANCE_ABS && Math.abs(pct) <= TOLERANCE_PCT) {
        rules.push({
          code: 'AMOUNT_TOLERANCE',
          status: 'WARN',
          severity: 'INFO',
          message: `Minor under-billing ($${diff.toFixed(2)} / ${pct}%) within ${TOLERANCE_PCT}% tolerance on ${po.poNumber}.`,
        });
      } else {
        rules.push({
          code: 'AMOUNT_TOLERANCE',
          status: 'FAIL',
          severity: 'REVIEW',
          message: `Invoice ($${ext.totalAmount.toLocaleString()}) under-bills non-split ${po.poNumber} ($${rem.toLocaleString()} remaining).`,
        });
      }
    } else if (diff <= TOLERANCE_ABS && pct <= TOLERANCE_PCT) {
      rules.push({
        code: 'AMOUNT_TOLERANCE',
        status: 'WARN',
        severity: 'INFO',
        message: `Overage of +$${diff.toFixed(2)} (+${pct}%) on ${po.poNumber} is within the ${TOLERANCE_PCT}% / $${TOLERANCE_ABS} auto-approval tolerance.`,
      });
    } else {
      rules.push({
        code: 'AMOUNT_TOLERANCE',
        status: 'FAIL',
        severity: 'REVIEW',
        message: `Overbilling detected: invoice ($${ext.totalAmount.toLocaleString()}) exceeds ${po.poNumber} remaining balance ($${rem.toLocaleString()}) by +$${diff.toFixed(2)} (+${pct}%), above the ${TOLERANCE_PCT}% / $${TOLERANCE_ABS} cap.`,
      });
    }
  }

  // 8. Monetary auto-approval cap
  if (ext.totalAmount != null && ext.totalAmount > AUTO_APPROVE_CAP) {
    rules.push({
      code: 'AUTO_APPROVE_CAP',
      status: 'FAIL',
      severity: 'REVIEW',
      message: `Invoice total ($${ext.totalAmount.toLocaleString()}) exceeds the $${AUTO_APPROVE_CAP.toLocaleString()} auto-approval cap; VP/Controller sign-off required.`,
    });
  } else {
    rules.push({
      code: 'AUTO_APPROVE_CAP',
      status: 'PASS',
      severity: 'INFO',
      message: `Within the $${AUTO_APPROVE_CAP.toLocaleString()} auto-approval threshold.`,
    });
  }

  // Final deterministic decision
  const hasReject = rules.some((r) => r.status === 'FAIL' && r.severity === 'REJECT');
  const hasReview = rules.some((r) => r.status === 'FAIL' && r.severity === 'REVIEW');
  const decision: Decision = hasReject ? 'REJECTED' : hasReview ? 'NEEDS_REVIEW' : 'APPROVED';

  if (decision === 'APPROVED' && po && poMatch.matched && ext.totalAmount != null) {
    poMatch.remainingAfter = Math.max(0, Number((po.remainingAmount - ext.totalAmount).toFixed(2)));
  }

  return { rules, decision, poMatch };
}