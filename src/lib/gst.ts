import { Decimal } from "./money";

export interface LineGstInput {
  unitPricePaise: bigint;
  quantity: number;
  discountPaise?: bigint;
  gstPercent: number;
  taxInclusive: boolean;
  isInterState: boolean;
}

export interface LineGstResult {
  grossPaise: bigint;
  discountPaise: bigint;
  taxablePaise: bigint;
  cgstPaise: bigint;
  sgstPaise: bigint;
  igstPaise: bigint;
  totalTaxPaise: bigint;
  lineTotalPaise: bigint;
}

/**
 * Computes exact GST breakup for a single invoice line item in integer paise.
 * Guarantees taxablePaise + cgstPaise + sgstPaise + igstPaise === lineTotalPaise.
 */
export function computeLineGst(input: LineGstInput): LineGstResult {
  if (!Number.isInteger(input.quantity) || input.quantity <= 0) {
    throw new Error("Line quantity must be a positive integer");
  }
  if (input.gstPercent < 0 || input.gstPercent > 100) {
    throw new Error("GST percent must be between 0 and 100");
  }

  const grossPaise = input.unitPricePaise * BigInt(input.quantity);
  const discountPaise = input.discountPaise ?? 0n;
  if (discountPaise < 0n || discountPaise > grossPaise) {
    throw new Error("Discount cannot be negative or exceed line gross amount");
  }

  const netAmountPaise = grossPaise - discountPaise;

  if (input.gstPercent === 0 || netAmountPaise === 0n) {
    return {
      grossPaise,
      discountPaise,
      taxablePaise: netAmountPaise,
      cgstPaise: 0n,
      sgstPaise: 0n,
      igstPaise: 0n,
      totalTaxPaise: 0n,
      lineTotalPaise: netAmountPaise,
    };
  }

  let taxablePaise: bigint;
  let totalTaxPaise: bigint;
  let lineTotalPaise: bigint;

  if (input.taxInclusive) {
    const divisor = new Decimal(1).plus(new Decimal(input.gstPercent).div(100));
    const taxableDec = new Decimal(netAmountPaise.toString())
      .div(divisor)
      .toDecimalPlaces(0, Decimal.ROUND_HALF_UP);
    taxablePaise = BigInt(taxableDec.toFixed(0));
    totalTaxPaise = netAmountPaise - taxablePaise;
    lineTotalPaise = netAmountPaise;
  } else {
    taxablePaise = netAmountPaise;
    const taxDec = new Decimal(taxablePaise.toString())
      .mul(input.gstPercent)
      .div(100)
      .toDecimalPlaces(0, Decimal.ROUND_HALF_UP);
    totalTaxPaise = BigInt(taxDec.toFixed(0));
    lineTotalPaise = taxablePaise + totalTaxPaise;
  }

  if (input.isInterState) {
    return {
      grossPaise,
      discountPaise,
      taxablePaise,
      cgstPaise: 0n,
      sgstPaise: 0n,
      igstPaise: totalTaxPaise,
      totalTaxPaise,
      lineTotalPaise,
    };
  }

  const cgstPaise = totalTaxPaise / 2n;
  const sgstPaise = totalTaxPaise - cgstPaise;

  return {
    grossPaise,
    discountPaise,
    taxablePaise,
    cgstPaise,
    sgstPaise,
    igstPaise: 0n,
    totalTaxPaise,
    lineTotalPaise,
  };
}
