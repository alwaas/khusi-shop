import webpush from "web-push";
import { NotificationChannel, NotificationEventType } from "@prisma/client";
import { prisma } from "../db";
import { AppError } from "../errors";
import { buildWhatsAppClickToChatUrl } from "../adapters/notification";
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

  // Disabled paid channels check
  if (input.channel === "WHATSAPP_CLOUD_API" || input.channel === "SMS") {
    throw new AppError(
      400,
      "PAID_PROVIDER_DISABLED",
      `Channel ${input.channel} is disabled by default. Use IN_APP, WEB_PUSH, or WHATSAPP_LINK.`
    );
  }

  const phone = customer.whatsappPhone || customer.phone;
  const whatsappUrl =
    phone && phone !== "0000000000" ? buildWhatsAppClickToChatUrl(phone, input.message) : null;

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
  if (input.channel === "WEB_PUSH" && customer.portalUser && getWebPushConfigured()) {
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
