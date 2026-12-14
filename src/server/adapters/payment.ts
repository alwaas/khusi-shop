import { buildUpiDeepLink } from "@/lib/upi";

export interface PaymentIntentInput {
  vpa: string;
  payeeName: string;
  amountPaise: bigint;
  reference: string;
  note: string;
}

export interface PaymentIntentOutput {
  provider: string;
  mode: "FREE_UPI_MANUAL_VERIFY" | "GATEWAY_DISABLED";
  upiDeepLink: string | null;
  requiresManualVerification: boolean;
  instructions: string;
}

/**
 * Provider interface for payment collection (supports free UPI QR now,
 * and future Razorpay / Cashfree merchant adapters without breaking domain services).
 */
export interface PaymentProvider {
  readonly id: string;
  readonly enabled: boolean;
  createPaymentIntent(input: PaymentIntentInput): Promise<PaymentIntentOutput>;
}

export class FreeUpiManualProvider implements PaymentProvider {
  public readonly id = "free-upi-manual";
  public readonly enabled = true;

  async createPaymentIntent(input: PaymentIntentInput): Promise<PaymentIntentOutput> {
    const upiDeepLink = buildUpiDeepLink({
      vpa: input.vpa,
      payeeName: input.payeeName,
      amountPaise: input.amountPaise,
      transactionRef: input.reference,
      transactionNote: input.note,
    });
    return {
      provider: this.id,
      mode: "FREE_UPI_MANUAL_VERIFY",
      upiDeepLink,
      requiresManualVerification: true,
      instructions:
        "Scan QR or open UPI app to pay. Submit the 12-digit UTR reference; shop staff will verify before crediting your Khata.",
    };
  }
}

export class RazorpayStubProvider implements PaymentProvider {
  public readonly id = "razorpay";
  public readonly enabled = false;

  async createPaymentIntent(): Promise<PaymentIntentOutput> {
    return {
      provider: this.id,
      mode: "GATEWAY_DISABLED",
      upiDeepLink: null,
      requiresManualVerification: true,
      instructions: "Paid Razorpay gateway adapter is disabled by default.",
    };
  }
}

export class CashfreeStubProvider implements PaymentProvider {
  public readonly id = "cashfree";
  public readonly enabled = false;

  async createPaymentIntent(): Promise<PaymentIntentOutput> {
    return {
      provider: this.id,
      mode: "GATEWAY_DISABLED",
      upiDeepLink: null,
      requiresManualVerification: true,
      instructions: "Paid Cashfree gateway adapter is disabled by default.",
    };
  }
}

export function getActivePaymentProvider(): PaymentProvider {
  return new FreeUpiManualProvider();
}
