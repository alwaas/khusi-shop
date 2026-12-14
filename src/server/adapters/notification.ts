import type {
  NotificationChannel,
  NotificationEventType,
} from "@prisma/client";

export interface NotificationDispatchInput {
  branchId: string;
  userId?: string | null;
  customerId?: string | null;
  phone?: string | null;
  eventType: NotificationEventType;
  title: string;
  message: string;
}

export interface NotificationDispatchResult {
  channel: NotificationChannel;
  delivered: boolean;
  externalUrl?: string;
  providerMessageId?: string;
  reason?: string;
}

export interface NotificationProvider {
  readonly channel: NotificationChannel;
  readonly enabled: boolean;
  send(input: NotificationDispatchInput): Promise<NotificationDispatchResult>;
}

/**
 * Generates a free WhatsApp click-to-chat URL (wa.me) with prefilled message.
 */
export function buildWhatsAppClickToChatUrl(
  phone: string,
  message: string
): string {
  const digits = phone.replace(/\D/g, "");
  const normalized = digits.length === 10 ? `91${digits}` : digits;
  return `https://wa.me/${normalized}?text=${encodeURIComponent(message)}`;
}

export class WhatsAppLinkProvider implements NotificationProvider {
  public readonly channel: NotificationChannel = "WHATSAPP_LINK";
  public readonly enabled = true;

  async send(
    input: NotificationDispatchInput
  ): Promise<NotificationDispatchResult> {
    if (!input.phone) {
      return {
        channel: this.channel,
        delivered: false,
        reason: "Missing customer phone",
      };
    }
    const externalUrl = buildWhatsAppClickToChatUrl(input.phone, input.message);
    return { channel: this.channel, delivered: true, externalUrl };
  }
}

export class WhatsAppCloudStubProvider implements NotificationProvider {
  public readonly channel: NotificationChannel = "WHATSAPP_CLOUD_API";

  get enabled(): boolean {
    return Boolean(
      process.env.WHATSAPP_PHONE_NUMBER_ID && process.env.WHATSAPP_ACCESS_TOKEN
    );
  }

  async send(
    input: NotificationDispatchInput
  ): Promise<NotificationDispatchResult> {
    if (!this.enabled) {
      return {
        channel: this.channel,
        delivered: false,
        reason:
          "Paid WhatsApp Cloud API adapter is disabled by default. Set WHATSAPP_PHONE_NUMBER_ID & WHATSAPP_ACCESS_TOKEN.",
      };
    }
    if (!input.phone) {
      return {
        channel: this.channel,
        delivered: false,
        reason: "Missing customer phone",
      };
    }

    const digits = input.phone.replace(/\D/g, "");
    const to = digits.length === 10 ? `91${digits}` : digits;
    const phoneId = process.env.WHATSAPP_PHONE_NUMBER_ID!;
    const token = process.env.WHATSAPP_ACCESS_TOKEN!;

    const res = await fetch(
      `https://graph.facebook.com/v20.0/${phoneId}/messages`,
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          messaging_product: "whatsapp",
          to,
          type: "text",
          text: { body: input.message },
        }),
      }
    );

    if (!res.ok) {
      return {
        channel: this.channel,
        delivered: false,
        reason: `WhatsApp Cloud API returned HTTP ${res.status}`,
      };
    }

    const json = (await res.json()) as { messages?: Array<{ id: string }> };
    return {
      channel: this.channel,
      delivered: true,
      providerMessageId: json.messages?.[0]?.id,
    };
  }
}

export class SmsStubProvider implements NotificationProvider {
  public readonly channel: NotificationChannel = "SMS";

  get enabled(): boolean {
    return Boolean(process.env.SMS_API_URL && process.env.SMS_API_KEY);
  }

  async send(
    input: NotificationDispatchInput
  ): Promise<NotificationDispatchResult> {
    if (!this.enabled) {
      return {
        channel: this.channel,
        delivered: false,
        reason:
          "Paid SMS gateway adapter is disabled by default. Set SMS_API_URL & SMS_API_KEY to enable.",
      };
    }
    if (!input.phone) {
      return {
        channel: this.channel,
        delivered: false,
        reason: "Missing customer phone",
      };
    }

    const res = await fetch(process.env.SMS_API_URL!, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${process.env.SMS_API_KEY!}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        sender: process.env.SMS_SENDER_ID || "KHUSHI",
        to: input.phone,
        message: input.message,
      }),
    });

    if (!res.ok) {
      return {
        channel: this.channel,
        delivered: false,
        reason: `SMS gateway returned HTTP ${res.status}`,
      };
    }

    return { channel: this.channel, delivered: true };
  }
}

export function getNotificationAdapterStatuses() {
  const waLink = new WhatsAppLinkProvider();
  const waCloud = new WhatsAppCloudStubProvider();
  const sms = new SmsStubProvider();
  return [
    { id: "IN_APP", name: "In-App Notification Center", enabled: true },
    {
      id: waLink.channel,
      name: "WhatsApp Click-to-Chat (wa.me)",
      enabled: waLink.enabled,
    },
    {
      id: waCloud.channel,
      name: "WhatsApp Business Cloud API",
      enabled: waCloud.enabled,
    },
    { id: sms.channel, name: "SMS Gateway Provider", enabled: sms.enabled },
  ];
}
