import { NextRequest } from "next/server";
import { prisma } from "@/server/db";
import { AppError, jsonError, jsonOk } from "@/server/errors";
import {
  CashfreeStubProvider,
  RazorpayStubProvider,
} from "@/server/adapters/payment";
import { verifyOrRejectPayment } from "@/server/services/payment.service";
import { DEFAULT_ROLE_PERMISSIONS } from "@/server/rbac";

/**
 * Signed payment gateway webhook receiver (Razorpay / Cashfree).
 * Rejects unconfigured gateways or invalid HMAC-SHA256 signatures.
 */
export async function POST(req: NextRequest) {
  try {
    const providerParam = (
      req.nextUrl.searchParams.get("provider") || "razorpay"
    ).toLowerCase();
    const rawBody = await req.text();

    let verification;
    if (providerParam === "cashfree") {
      const cf = new CashfreeStubProvider();
      verification = cf.verifyWebhookSignature(
        rawBody,
        req.headers.get("x-webhook-timestamp"),
        req.headers.get("x-webhook-signature")
      );
    } else if (providerParam === "razorpay") {
      const rzp = new RazorpayStubProvider();
      verification = rzp.verifyWebhookSignature(
        rawBody,
        req.headers.get("x-razorpay-signature")
      );
    } else {
      throw new AppError(
        400,
        "UNKNOWN_PROVIDER",
        "Unsupported webhook provider"
      );
    }

    if (!verification.valid) {
      throw new AppError(
        401,
        "INVALID_WEBHOOK_SIGNATURE",
        verification.reason || "Invalid signature"
      );
    }

    if (!verification.paymentId) {
      return jsonOk({
        received: true,
        verified: false,
        reason: "Missing internalPaymentId note",
      });
    }

    const payment = await prisma.payment.findUnique({
      where: { id: verification.paymentId },
    });
    if (!payment) {
      throw new AppError(
        404,
        "PAYMENT_NOT_FOUND",
        "Referenced payment not found"
      );
    }

    if (payment.status === "VERIFIED") {
      return jsonOk({
        received: true,
        alreadyVerified: true,
        paymentId: payment.id,
      });
    }

    const owner = await prisma.user.findFirst({
      where: {
        branchId: payment.branchId,
        role: { code: "OWNER" },
        isActive: true,
      },
    });
    if (!owner) {
      throw new AppError(
        500,
        "OWNER_NOT_FOUND",
        "No active branch owner for webhook verification"
      );
    }

    const verified = await verifyOrRejectPayment(
      { paymentId: payment.id, decision: "VERIFY" },
      {
        id: owner.id,
        branchId: payment.branchId,
        roleCode: "OWNER",
        customerId: null,
        name: owner.name,
        email: owner.email,
        permissions: DEFAULT_ROLE_PERMISSIONS.OWNER,
      },
      req.headers.get("x-forwarded-for")
    );

    return jsonOk({ received: true, verified: true, paymentId: verified.id });
  } catch (err) {
    return jsonError(err);
  }
}
