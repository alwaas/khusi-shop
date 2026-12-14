import { NextRequest } from "next/server";
import { z } from "zod";
import { NotificationChannel, NotificationEventType } from "@prisma/client";
import { prisma } from "@/server/db";
import { requireSessionUser, verifySameOrigin } from "@/server/auth";
import {
  PERMISSIONS,
  requirePermission,
  requireShopStaff,
} from "@/server/rbac";
import { jsonError, jsonOk } from "@/server/errors";
import { dispatchCustomerNotification } from "@/server/services/notification.service";

const sendSchema = z.object({
  mode: z
    .enum(["CUSTOMER_REMINDER", "ANNOUNCEMENT"])
    .default("CUSTOMER_REMINDER"),
  customerId: z.string().optional(),
  eventType: z
    .enum([
      "PAYMENT_DUE",
      "OVERDUE_PAYMENT",
      "PAYMENT_RECEIVED",
      "NEW_ITEM_AVAILABLE",
      "SHOP_ANNOUNCEMENT",
      "OFFER",
    ])
    .default("PAYMENT_DUE"),
  channel: z
    .enum(["IN_APP", "WEB_PUSH", "WHATSAPP_LINK", "WHATSAPP_CLOUD_API", "SMS"])
    .default("WHATSAPP_LINK"),
  title: z.string().min(2).max(120),
  message: z.string().min(3).max(800),
  isOffer: z.boolean().optional(),
  bypassCooldown: z.boolean().optional(),
});

export async function GET() {
  try {
    const user = await requireSessionUser();

    const [notifications, announcements] = await Promise.all([
      prisma.notification.findMany({
        where:
          user.roleCode === "CUSTOMER"
            ? {
                branchId: user.branchId,
                customerId: user.customerId || "__none__",
              }
            : { branchId: user.branchId },
        include: {
          customer: { select: { id: true, name: true, phone: true } },
        },
        orderBy: { createdAt: "desc" },
        take: 50,
      }),
      prisma.announcement.findMany({
        where: { branchId: user.branchId, isActive: true },
        orderBy: { createdAt: "desc" },
        take: 10,
      }),
    ]);

    return jsonOk({ notifications, announcements });
  } catch (err) {
    return jsonError(err);
  }
}

export async function POST(req: NextRequest) {
  try {
    await verifySameOrigin();
    const user = await requireSessionUser();
    requireShopStaff(user);
    requirePermission(user, PERMISSIONS.SEND_NOTIFICATIONS);

    const parsed = sendSchema.parse(await req.json());

    if (parsed.mode === "ANNOUNCEMENT") {
      const announcement = await prisma.announcement.create({
        data: {
          branchId: user.branchId,
          title: parsed.title.trim(),
          message: parsed.message.trim(),
          isOffer: Boolean(parsed.isOffer),
          createdByUserId: user.id,
        },
      });
      return jsonOk({ announcement }, 201);
    }

    if (!parsed.customerId) {
      return jsonOk(
        {
          error: {
            code: "CUSTOMER_REQUIRED",
            message: "customerId is required",
          },
        },
        400
      );
    }

    const result = await dispatchCustomerNotification({
      branchId: user.branchId,
      customerId: parsed.customerId,
      eventType: parsed.eventType as NotificationEventType,
      channel: parsed.channel as NotificationChannel,
      title: parsed.title.trim(),
      message: parsed.message.trim(),
      bypassCooldown: parsed.bypassCooldown,
    });

    return jsonOk(result, 201);
  } catch (err) {
    return jsonError(err);
  }
}

export async function PATCH(req: NextRequest) {
  try {
    await verifySameOrigin();
    const user = await requireSessionUser();
    const body = (await req.json()) as { id?: string };

    await prisma.notification.updateMany({
      where: {
        branchId: user.branchId,
        ...(body.id ? { id: body.id } : {}),
        ...(user.roleCode === "CUSTOMER"
          ? { customerId: user.customerId || "__none__" }
          : {}),
      },
      data: { isRead: true },
    });

    return jsonOk({ success: true });
  } catch (err) {
    return jsonError(err);
  }
}
