import Decimal from "decimal.js";

Decimal.set({
  precision: 28,
  rounding: Decimal.ROUND_HALF_UP,
});

export { Decimal };

/**
 * Converts a rupee string, number, or Decimal into integer paise (BigInt).
 * Never uses native floating-point arithmetic for financial persistence.
 */
export function rupeesToPaise(rupees: string | number | Decimal): bigint {
  const d = new Decimal(rupees);
  if (!d.isFinite()) {
    throw new Error("Invalid monetary amount");
  }
  return BigInt(
    d.mul(100).toDecimalPlaces(0, Decimal.ROUND_HALF_UP).toFixed(0)
  );
}

/**
 * Formats integer paise into a plain 2-decimal rupee string (e.g. "1250.50").
 */
export function paiseToRupeesString(paise: bigint | number | string): string {
  const value = typeof paise === "bigint" ? paise : BigInt(paise);
  const negative = value < 0n;
  const abs = negative ? -value : value;
  const whole = abs / 100n;
  const frac = (abs % 100n).toString().padStart(2, "0");
  return `${negative ? "-" : ""}${whole.toString()}.${frac}`;
}

/**
 * Formats integer paise into Indian Rupee display format (e.g. "₹1,25,000.50").
 */
export function formatINR(paise: bigint | number | string): string {
  const value = typeof paise === "bigint" ? paise : BigInt(paise);
  const negative = value < 0n;
  const abs = negative ? -value : value;
  const wholeStr = (abs / 100n).toString();
  const fracStr = (abs % 100n).toString().padStart(2, "0");

  // Indian numbering system: last 3 digits, then groups of 2
  let formattedWhole = wholeStr;
  if (wholeStr.length > 3) {
    const lastThree = wholeStr.slice(-3);
    const rest = wholeStr.slice(0, -3);
    formattedWhole =
      rest.replace(/\B(?=(\d{2})+(?!\d))/g, ",") + "," + lastThree;
  }

  return `${negative ? "-" : ""}₹${formattedWhole}.${fracStr}`;
}

/**
 * Computes percentage of integer paise using Decimal ROUND_HALF_UP.
 */
export function percentOfPaise(
  basePaise: bigint,
  percent: number | string
): bigint {
  const result = new Decimal(basePaise.toString())
    .mul(new Decimal(percent))
    .div(100)
    .toDecimalPlaces(0, Decimal.ROUND_HALF_UP);
  return BigInt(result.toFixed(0));
}

/**
 * Computes basis points (100 bps = 1%) of integer paise using Decimal ROUND_HALF_UP.
 */
export function bpsOfPaise(basePaise: bigint, bps: number): bigint {
  const result = new Decimal(basePaise.toString())
    .mul(bps)
    .div(10000)
    .toDecimalPlaces(0, Decimal.ROUND_HALF_UP);
  return BigInt(result.toFixed(0));
}

/**
 * Converts BigInt paise safely to Number for JSON serialization when within safe range.
 */
export function paiseToJsonNumber(paise: bigint): number {
  const abs = paise < 0n ? -paise : paise;
  if (abs > BigInt(Number.MAX_SAFE_INTEGER)) {
    throw new Error("Monetary value exceeds MAX_SAFE_INTEGER");
  }
  return Number(paise);
}
