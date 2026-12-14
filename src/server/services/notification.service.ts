import webpush from "web-push";
import { NotificationChannel, NotificationEventType } from "@prisma/client";
import { prisma } from "../db";
import { AppError } from "../errors";
import {
  buildWhatsAppClickToChatUrl,
  SmsStubProvider,
  WhatsAppCloudStubProvider,
} from "../adapters/notification";
import { publishRealtimeEvent } from "../realtime";

const COOLDOWN_HOURS = 12;

function getWebPushConfigured(): boolean {
  const pub = process.env.VAPID_PUBLIC_KEY;
  const priv = process.env.VAPID_PRIVATE_KEY;
  const subj = process.env.VAPID_SUBJECT || "mailto:owner@khusishop.local";
  if (pub && priv) {
    webpush.setVapidDetails(subj, pub, priv);
    return true;
  }
  return false;
}

export async function dispatchCustomerNotification(input: {
  branchId: string;
  customerId: string;
  eventType: NotificationEventType;
  channel: NotificationChannel;
  title: string;
  message: string;
  bypassCooldown?: boolean;
}) {
  const customer = await prisma.customer.findFirst({
    where: { id: input.customerId, branchId: input.branchId },
    include: { portalUser: true },
  });
  if (!customer) {
    throw new AppError(404, "CUSTOMER_NOT_FOUND", "Customer not found");
  }

  // Respect opt-in preference
  if (!customer.notifyOptIn) {
    return {
      skipped: true,
      reason: "Customer opted out of notifications",
      whatsappUrl: null,
    };
  }

  // Enforce cooldown rate limit per customer + eventType
  const cooldownKey = `${input.branchId}:${customer.id}:${input.eventType}`;
  if (!input.bypassCooldown) {
    const cutoff = new Date(Date.now() - COOLDOWN_HOURS * 3600 * 1000);
    const recent = await prisma.notification.findFirst({
      where: {
        branchId: input.branchId,
        customerId: customer.id,
        eventType: input.eventType,
        createdAt: { gte: cutoff },
      },
    });
    if (recent) {
      throw new AppError(
        429,
        "NOTIFICATION_RATE_LIMITED",
        `A ${input.eventType} reminder was already sent to ${customer.name} within the last ${COOLDOWN_HOURS} hours.`
      );
    }
  }

  // Execute optional configured paid adapters when enabled via environment variables
  const phone = customer.whatsappPhone || customer.phone;
  if (input.channel === "WHATSAPP_CLOUD_API") {
    const waCloud = new WhatsAppCloudStubProvider();
    if (!waCloud.enabled) {
      throw new AppError(
        400,
        "PAID_PROVIDER_DISABLED",
        "WhatsApp Cloud API is disabled by default. Configure WHATSAPP_PHONE_NUMBER_ID & WHATSAPP_ACCESS_TOKEN."
      );
    }
    const res = await waCloud.send({
      branchId: input.branchId,
      customerId: customer.id,
      phone,
      eventType: input.eventType,
      title: input.title,
      message: input.message,
    });
    if (!res.delivered) {
      throw new AppError(
        502,
        "PROVIDER_DELIVERY_FAILED",
        res.reason || "WhatsApp delivery failed"
      );
    }
  } else if (input.channel === "SMS") {
    const sms = new SmsStubProvider();
    if (!sms.enabled) {
      throw new AppError(
        400,
        "PAID_PROVIDER_DISABLED",
        "SMS Gateway is disabled by default. Configure SMS_API_URL & SMS_API_KEY."
      );
    }
    const res = await sms.send({
      branchId: input.branchId,
      customerId: customer.id,
      phone,
      eventType: input.eventType,
      title: input.title,
      message: input.message,
    });
    if (!res.delivered) {
      throw new AppError(
        502,
        "PROVIDER_DELIVERY_FAILED",
        res.reason || "SMS delivery failed"
      );
    }
  }
  const whatsappUrl =
    phone && phone !== "0000000000"
      ? buildWhatsAppClickToChatUrl(phone, input.message)
      : null;

  const notification = await prisma.notification.create({
    data: {
      branchId: input.branchId,
      userId: customer.portalUser?.id ?? null,
      customerId: customer.id,
      eventType: input.eventType,
      channel: input.channel,
      title: input.title,
      message: input.message,
      actionUrl: whatsappUrl,
      cooldownKey,
      status: "SENT",
    },
  });

  // Attempt free Web Push if configured and user has subscriptions
  if (
    input.channel === "WEB_PUSH" &&
    customer.portalUser &&
    getWebPushConfigured()
  ) {
    const subs = await prisma.pushSubscription.findMany({
      where: { userId: customer.portalUser.id },
    });
    for (const sub of subs) {
      try {
        await webpush.sendNotification(
          {
            endpoint: sub.endpoint,
            keys: { p256dh: sub.p256dh, auth: sub.auth },
          },
          JSON.stringify({ title: input.title, body: input.message })
        );
      } catch {
        // Ignore stale push subscription
      }
    }
  }

  await publishRealtimeEvent({
    branchId: input.branchId,
    customerId: customer.id,
    eventType: "notification.created",
    payload: { notificationId: notification.id, title: input.title },
  });

  return {
    skipped: false,
    notification,
    whatsappUrl,
  };
}
