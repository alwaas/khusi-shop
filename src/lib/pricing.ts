export type EffectivePricingTier =
  "RETAIL" | "WHOLESALE" | "BULK" | "CUSTOMER_SPECIFIC";

export interface VariantPriceProfile {
  retailPricePaise: bigint;
  wholesalePricePaise: bigint;
  bulkPricePaise: bigint;
  bulkMinQty: number;
}

export interface PriceResolutionInput {
  variant: VariantPriceProfile;
  customerTier: "RETAIL" | "WHOLESALE" | "BULK";
  quantity: number;
  customPricePaise?: bigint | null;
}

/**
 * Resolves the unit price in paise based on customer-specific overrides,
 * bulk minimum quantity thresholds, and customer tier.
 */
export function resolveVariantUnitPrice(input: PriceResolutionInput): {
  unitPricePaise: bigint;
  appliedTier: EffectivePricingTier;
} {
  if (input.customPricePaise !== undefined && input.customPricePaise !== null) {
    return {
      unitPricePaise: input.customPricePaise,
      appliedTier: "CUSTOMER_SPECIFIC",
    };
  }

  if (
    input.quantity >= input.variant.bulkMinQty &&
    input.variant.bulkMinQty > 0 &&
    input.variant.bulkPricePaise > 0n
  ) {
    return {
      unitPricePaise: input.variant.bulkPricePaise,
      appliedTier: "BULK",
    };
  }

  if (input.customerTier === "BULK" && input.variant.bulkPricePaise > 0n) {
    return {
      unitPricePaise: input.variant.bulkPricePaise,
      appliedTier: "BULK",
    };
  }

  if (input.customerTier === "WHOLESALE") {
    return {
      unitPricePaise: input.variant.wholesalePricePaise,
      appliedTier: "WHOLESALE",
    };
  }

  return {
    unitPricePaise: input.variant.retailPricePaise,
    appliedTier: "RETAIL",
  };
}
