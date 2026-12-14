/**
 * Returns the Indian Financial Year label (April 1 – March 31), e.g., "26-27".
 */
export function getIndianFinancialYear(date: Date = new Date()): string {
  const month = date.getMonth() + 1; // 1-12
  const year = date.getFullYear();
  const startYear = month >= 4 ? year : year - 1;
  const endYear = startYear + 1;
  return `${String(startYear).slice(-2)}-${String(endYear).slice(-2)}`;
}

/**
 * Formats a sequential financial-year invoice number (e.g. "INV/26-27/00001").
 */
export function formatInvoiceNumber(
  prefix: string,
  financialYear: string,
  sequence: number
): string {
  const cleanPrefix = prefix.trim().toUpperCase() || "INV";
  return `${cleanPrefix}/${financialYear}/${String(sequence).padStart(5, "0")}`;
}
