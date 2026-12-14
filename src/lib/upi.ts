import { paiseToRupeesString } from "./money";

export interface UpiLinkInput {
  vpa: string;
  payeeName: string;
  amountPaise?: bigint;
  transactionNote?: string;
  transactionRef?: string;
}

/**
 * Generates an NPCI-compliant UPI deep link for free direct bank/UPI payments.
 */
export function buildUpiDeepLink(input: UpiLinkInput): string {
  const params = new URLSearchParams();
  params.set("pa", input.vpa.trim());
  params.set("pn", input.payeeName.trim());
  params.set("cu", "INR");
  if (input.amountPaise !== undefined && input.amountPaise > 0n) {
    params.set("am", paiseToRupeesString(input.amountPaise));
  }
  if (input.transactionNote) {
    params.set("tn", input.transactionNote.slice(0, 80));
  }
  if (input.transactionRef) {
    params.set("tr", input.transactionRef.slice(0, 35));
  }
  return `upi://pay?${params.toString()}`;
}
