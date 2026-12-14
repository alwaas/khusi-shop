/**
 * Client-safe currency and date formatting utilities.
 */
export function inr(
  paise: number | string | bigint | null | undefined
): string {
  if (paise === null || paise === undefined) return "₹0.00";
  const val =
    typeof paise === "bigint" ? paise : BigInt(Math.round(Number(paise)));
  const neg = val < 0n;
  const abs = neg ? -val : val;
  const wholeStr = (abs / 100n).toString();
  const fracStr = (abs % 100n).toString().padStart(2, "0");

  let formattedWhole = wholeStr;
  if (wholeStr.length > 3) {
    const lastThree = wholeStr.slice(-3);
    const rest = wholeStr.slice(0, -3);
    formattedWhole =
      rest.replace(/\B(?=(\d{2})+(?!\d))/g, ",") + "," + lastThree;
  }
  return `${neg ? "-" : ""}₹${formattedWhole}.${fracStr}`;
}

export function paiseToRupeesInput(paise: number | string | bigint): string {
  const val =
    typeof paise === "bigint" ? paise : BigInt(Math.round(Number(paise)));
  const whole = val / 100n;
  const frac = (val < 0n ? -val : val) % 100n;
  return `${whole}.${frac.toString().padStart(2, "0")}`;
}

export function formatDate(iso: string | Date | null | undefined): string {
  if (!iso) return "-";
  const d = typeof iso === "string" ? new Date(iso) : iso;
  return d.toLocaleDateString("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  });
}

export function formatDateTime(iso: string | Date | null | undefined): string {
  if (!iso) return "-";
  const d = typeof iso === "string" ? new Date(iso) : iso;
  return d.toLocaleString("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}
