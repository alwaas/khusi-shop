import crypto from "crypto";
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
  mode: "FREE_UPI_MANUAL_VERIFY" | "GATEWAY_ACTIVE" | "GATEWAY_DISABLED";
  upiDeepLink: string | null;
  requiresManualVerification: boolean;
  instructions: string;
}

export interface PaymentWebhookVerification {
  valid: boolean;
  provider: string;
  paymentId?: string;
  utrReference?: string;
  amountPaise?: bigint;
  reason?: string;
}

/**
 * Provider interface for payment collection (supports free UPI QR now,
 * plus Razorpay & Cashfree gateway adapters activated only when env credentials are provided).
 */
export interface PaymentProvider {
  readonly id: string;
  readonly enabled: boolean;
  createPaymentIntent(input: PaymentIntentInput): Promise<PaymentIntentOutput>;
}

export class FreeUpiManualProvider implements PaymentProvider {
  public readonly id = "free-upi-manual";
  public readonly enabled = true;

  async createPaymentIntent(
    input: PaymentIntentInput
  ): Promise<PaymentIntentOutput> {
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

  get enabled(): boolean {
    return Boolean(
      process.env.RAZORPAY_KEY_ID && process.env.RAZORPAY_KEY_SECRET
    );
  }

  async createPaymentIntent(
    input: PaymentIntentInput
  ): Promise<PaymentIntentOutput> {
    if (!this.enabled) {
      return {
        provider: this.id,
        mode: "GATEWAY_DISABLED",
        upiDeepLink: null,
        requiresManualVerification: true,
        instructions:
          "Paid Razorpay gateway adapter is disabled by default. Set RAZORPAY_KEY_ID & RAZORPAY_KEY_SECRET to enable.",
      };
    }
    return {
      provider: this.id,
      mode: "GATEWAY_ACTIVE",
      upiDeepLink: null,
      requiresManualVerification: false,
      instructions: `Razorpay checkout ready for reference ${input.reference}.`,
    };
  }

  verifyWebhookSignature(
    rawBody: string,
    signature: string | null
  ): PaymentWebhookVerification {
    const secret = process.env.RAZORPAY_WEBHOOK_SECRET;
    if (!secret) {
      return {
        valid: false,
        provider: this.id,
        reason: "RAZORPAY_WEBHOOK_SECRET not configured",
      };
    }
    if (!signature) {
      return {
        valid: false,
        provider: this.id,
        reason: "Missing X-Razorpay-Signature header",
      };
    }
    const expected = crypto
      .createHmac("sha256", secret)
      .update(rawBody)
      .digest("hex");
    const sigBuf = Buffer.from(signature, "utf8");
    const expBuf = Buffer.from(expected, "utf8");
    if (
      sigBuf.length !== expBuf.length ||
      !crypto.timingSafeEqual(sigBuf, expBuf)
    ) {
      return {
        valid: false,
        provider: this.id,
        reason: "Invalid Razorpay HMAC signature",
      };
    }
    const parsed = JSON.parse(rawBody) as {
      payload?: {
        payment?: {
          entity?: {
            notes?: { internalPaymentId?: string };
            acquirer_data?: { rrn?: string };
            amount?: number;
          };
        };
      };
    };
    const entity = parsed.payload?.payment?.entity;
    return {
      valid: true,
      provider: this.id,
      paymentId: entity?.notes?.internalPaymentId,
      utrReference: entity?.acquirer_data?.rrn,
      amountPaise:
        entity?.amount !== undefined ? BigInt(entity.amount) : undefined,
    };
  }
}

export class CashfreeStubProvider implements PaymentProvider {
  public readonly id = "cashfree";

  get enabled(): boolean {
    return Boolean(
      process.env.CASHFREE_APP_ID && process.env.CASHFREE_SECRET_KEY
    );
  }

  async createPaymentIntent(
    input: PaymentIntentInput
  ): Promise<PaymentIntentOutput> {
    if (!this.enabled) {
      return {
        provider: this.id,
        mode: "GATEWAY_DISABLED",
        upiDeepLink: null,
        requiresManualVerification: true,
        instructions:
          "Paid Cashfree gateway adapter is disabled by default. Set CASHFREE_APP_ID & CASHFREE_SECRET_KEY to enable.",
      };
    }
    return {
      provider: this.id,
      mode: "GATEWAY_ACTIVE",
      upiDeepLink: null,
      requiresManualVerification: false,
      instructions: `Cashfree order ready for reference ${input.reference}.`,
    };
  }

  verifyWebhookSignature(
    rawBody: string,
    timestamp: string | null,
    signature: string | null
  ): PaymentWebhookVerification {
    const secret = process.env.CASHFREE_SECRET_KEY;
    if (!secret) {
      return {
        valid: false,
        provider: this.id,
        reason: "CASHFREE_SECRET_KEY not configured",
      };
    }
    if (!timestamp || !signature) {
      return {
        valid: false,
        provider: this.id,
        reason: "Missing Cashfree signature headers",
      };
    }
    const expected = crypto
      .createHmac("sha256", secret)
      .update(`${timestamp}${rawBody}`)
      .digest("base64");
    const sigBuf = Buffer.from(signature, "utf8");
    const expBuf = Buffer.from(expected, "utf8");
    if (
      sigBuf.length !== expBuf.length ||
      !crypto.timingSafeEqual(sigBuf, expBuf)
    ) {
      return {
        valid: false,
        provider: this.id,
        reason: "Invalid Cashfree HMAC signature",
      };
    }
    const parsed = JSON.parse(rawBody) as {
      data?: {
        order?: { order_tags?: { internalPaymentId?: string } };
        payment?: { bank_reference?: string; payment_amount?: number };
      };
    };
    return {
      valid: true,
      provider: this.id,
      paymentId: parsed.data?.order?.order_tags?.internalPaymentId,
      utrReference: parsed.data?.payment?.bank_reference,
      amountPaise:
        parsed.data?.payment?.payment_amount !== undefined
          ? BigInt(Math.round(parsed.data.payment.payment_amount * 100))
          : undefined,
    };
  }
}

export function getActivePaymentProvider(): PaymentProvider {
  const rzp = new RazorpayStubProvider();
  if (rzp.enabled) return rzp;
  const cf = new CashfreeStubProvider();
  if (cf.enabled) return cf;
  return new FreeUpiManualProvider();
}

export function getPaymentAdapterStatuses() {
  const free = new FreeUpiManualProvider();
  const rzp = new RazorpayStubProvider();
  const cf = new CashfreeStubProvider();
  return [
    { id: free.id, name: "Free UPI QR & Manual Verify", enabled: free.enabled },
    { id: rzp.id, name: "Razorpay Payment Gateway", enabled: rzp.enabled },
    { id: cf.id, name: "Cashfree Payment Gateway", enabled: cf.enabled },
  ];
}
