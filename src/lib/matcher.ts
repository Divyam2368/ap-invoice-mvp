import type { InvoiceExtraction, PoMatchInfo, PurchaseOrder, Vendor } from '@/types/ap';

export const normName = (s?: string | null) =>
  (s || '')
    .toLowerCase()
    .replace(/\b(inc|llc|corp|corporation|co|ltd|limited|company)\b/g, '')
    .replace(/[^a-z0-9]/g, '');

export const normCode = (s?: string | null) =>
  (s || '').toUpperCase().replace(/[^A-Z0-9]/g, '');

export interface MatchOutcome {
  vendor: Vendor | null;
  po: PurchaseOrder | null;
  poMatch: PoMatchInfo;
  matchNote: string;
}

export function matchVendorAndPo(
  ext: InvoiceExtraction,
  vendors: Vendor[],
  pos: PurchaseOrder[]
): MatchOutcome {
  const targetVendor = normName(ext.vendorName);
  const vendor =
    vendors.find((v) => {
      const names = [v.name, ...v.aliases].map(normName);
      return targetVendor.length > 0 && names.includes(targetVendor);
    }) ?? null;

  const emptyPoMatch: PoMatchInfo = {
    matched: false,
    matchType: 'NONE',
    poNumber: ext.poReference,
    poTotal: null,
    remainingBefore: null,
    remainingAfter: null,
    varianceAmount: null,
    variancePct: null,
  };

  // 1. Explicit PO reference printed on invoice
  if (ext.poReference) {
    const code = normCode(ext.poReference);
    const po = pos.find((p) => normCode(p.poNumber) === code) ?? null;

    if (!po) {
      return {
        vendor,
        po: null,
        poMatch: emptyPoMatch,
        matchNote: `Explicit PO "${ext.poReference}" was not found in the procurement ledger.`,
      };
    }
    if (vendor && po.vendorId !== vendor.id) {
      return {
        vendor,
        po: null,
        poMatch: emptyPoMatch,
        matchNote: `PO ${po.poNumber} belongs to a different vendor than "${vendor.name}".`,
      };
    }
    return {
      vendor,
      po,
      poMatch: {
        matched: true,
        matchType: 'EXPLICIT',
        poNumber: po.poNumber,
        poTotal: po.totalAmount,
        remainingBefore: po.remainingAmount,
        remainingAfter: po.remainingAmount,
        varianceAmount: null,
        variancePct: null,
      },
      matchNote: `Explicitly matched ${po.poNumber} ($${po.remainingAmount.toLocaleString()} remaining of $${po.totalAmount.toLocaleString()}).`,
    };
  }

  // 2. Implied PO fallback (only if approved vendor has exactly 1 active PO in same currency)
  if (vendor && vendor.approved) {
    const openPos = pos.filter(
      (p) => p.vendorId === vendor.id && p.status !== 'CLOSED' && p.remainingAmount > 0 && p.currency === ext.currency
    );

    if (openPos.length === 1) {
      const po = openPos[0];
      return {
        vendor,
        po,
        poMatch: {
          matched: true,
          matchType: 'IMPLIED',
          poNumber: po.poNumber,
          poTotal: po.totalAmount,
          remainingBefore: po.remainingAmount,
          remainingAfter: po.remainingAmount,
          varianceAmount: null,
          variancePct: null,
        },
        matchNote: `No PO printed on invoice; implied match to sole open PO ${po.poNumber} for ${vendor.name}.`,
      };
    }

    if (openPos.length > 1) {
      return {
        vendor,
        po: null,
        poMatch: emptyPoMatch,
        matchNote: `No PO printed and ${vendor.name} has ${openPos.length} open POs—ambiguous match.`,
      };
    }
  }

  return {
    vendor,
    po: null,
    poMatch: emptyPoMatch,
    matchNote: 'No explicit PO reference provided and no single open PO could be inferred.',
  };
}