import { bpsOfPaise, Decimal, formatINR } from "./money";

export interface LateFeeRuleConfig {
  enabled: boolean;
  feeType: "PERCENT_PER_DAY" | "PERCENT_PER_MONTH" | "FLAT_FEE";
  rateBps: number; // e.g., 5 = 0.05%, 150 = 1.50%
  flatFeePaise: bigint;
  gracePeriodDays: number;
  maxCapPercentBps: number; // e.g., 1000 = 10%
  maxCapPaise: bigint;
  calculationMode: "SIMPLE" | "COMPOUND";
  startDate?: Date | null;
  stopDate?: Date | null;
}

export interface LateFeeCalcInput {
  overduePrincipalPaise: bigint;
  dueDate: Date;
  asOfDate: Date;
  rule: LateFeeRuleConfig;
  alreadyChargedPaise: bigint;
  customerExempt?: boolean;
}

export interface LateFeeCalcResult {
  billableDays: number;
  cumulativeTargetFeePaise: bigint;
  deltaFeePaise: bigint;
  capped: boolean;
}

function startOfUtcDay(date: Date): number {
  return Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate());
}

/**
 * Calculates deterministic, idempotent-friendly incremental late fee in integer paise.
 * Supports grace periods, start/stop dates, simple/compound modes, flat fees, and max caps.
 */
export function calculateLateFeeForSale(
  input: LateFeeCalcInput
): LateFeeCalcResult {
  const {
    overduePrincipalPaise,
    dueDate,
    asOfDate,
    rule,
    alreadyChargedPaise,
    customerExempt,
  } = input;

  if (!rule.enabled || customerExempt || overduePrincipalPaise <= 0n) {
    return {
      billableDays: 0,
      cumulativeTargetFeePaise: alreadyChargedPaise,
      deltaFeePaise: 0n,
      capped: false,
    };
  }

  const effectiveAsOfMs =
    rule.stopDate && startOfUtcDay(asOfDate) > startOfUtcDay(rule.stopDate)
      ? startOfUtcDay(rule.stopDate)
      : startOfUtcDay(asOfDate);

  const dueMs = startOfUtcDay(dueDate);
  if (rule.startDate && effectiveAsOfMs < startOfUtcDay(rule.startDate)) {
    return {
      billableDays: 0,
      cumulativeTargetFeePaise: alreadyChargedPaise,
      deltaFeePaise: 0n,
      capped: false,
    };
  }

  const overdueDays = Math.floor((effectiveAsOfMs - dueMs) / 86_400_000);
  const billableDays = overdueDays - Math.max(0, rule.gracePeriodDays);

  if (billableDays <= 0) {
    return {
      billableDays: 0,
      cumulativeTargetFeePaise: alreadyChargedPaise,
      deltaFeePaise: 0n,
      capped: false,
    };
  }

  const principalDec = new Decimal(overduePrincipalPaise.toString());
  let rawTargetFeePaise = 0n;

  if (rule.feeType === "FLAT_FEE") {
    rawTargetFeePaise = rule.flatFeePaise;
  } else {
    const dailyRateDec =
      rule.feeType === "PERCENT_PER_DAY"
        ? new Decimal(rule.rateBps).div(10000)
        : new Decimal(rule.rateBps).div(10000).div(30);

    if (rule.calculationMode === "COMPOUND") {
      const factor = new Decimal(1)
        .plus(dailyRateDec)
        .pow(billableDays)
        .minus(1);
      rawTargetFeePaise = BigInt(
        principalDec
          .mul(factor)
          .toDecimalPlaces(0, Decimal.ROUND_HALF_UP)
          .toFixed(0)
      );
    } else {
      rawTargetFeePaise = BigInt(
        principalDec
          .mul(dailyRateDec)
          .mul(billableDays)
          .toDecimalPlaces(0, Decimal.ROUND_HALF_UP)
          .toFixed(0)
      );
    }
  }

  // Apply caps
  let effectiveCap = rawTargetFeePaise;
  let capped = false;

  if (rule.maxCapPercentBps > 0) {
    const pctCap = bpsOfPaise(overduePrincipalPaise, rule.maxCapPercentBps);
    if (pctCap < effectiveCap) {
      effectiveCap = pctCap;
      capped = true;
    }
  }

  if (rule.maxCapPaise > 0n && rule.maxCapPaise < effectiveCap) {
    effectiveCap = rule.maxCapPaise;
    capped = true;
  }

  const cumulativeTargetFeePaise =
    effectiveCap > alreadyChargedPaise ? effectiveCap : alreadyChargedPaise;
  const deltaFeePaise =
    cumulativeTargetFeePaise > alreadyChargedPaise
      ? cumulativeTargetFeePaise - alreadyChargedPaise
      : 0n;

  return {
    billableDays,
    cumulativeTargetFeePaise,
    deltaFeePaise,
    capped,
  };
}

/**
 * Generates a clear, customer-visible policy notice for bills and PDFs.
 */
export function formatLateFeePolicySummary(rule: LateFeeRuleConfig): string {
  if (!rule.enabled) {
    return "Late fee: No automatic late fee applied (0%).";
  }
  const pctStr = (rule.rateBps / 100).toFixed(2);
  const capPctStr = (rule.maxCapPercentBps / 100).toFixed(1);
  const modeLabel = rule.calculationMode === "COMPOUND" ? "compound" : "simple";

  if (rule.feeType === "FLAT_FEE") {
    return `Late fee: Flat ${formatINR(rule.flatFeePaise)} after ${rule.gracePeriodDays}-day grace period.`;
  }

  const unit = rule.feeType === "PERCENT_PER_DAY" ? "per day" : "per month";
  return `Late fee: ${pctStr}% ${unit} (${modeLabel}) after ${rule.gracePeriodDays}-day grace period, capped at ${capPctStr}%${rule.maxCapPaise > 0n ? ` / ${formatINR(rule.maxCapPaise)}` : ""}.`;
}
