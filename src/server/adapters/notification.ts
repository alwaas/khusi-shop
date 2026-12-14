import type { NotificationChannel, NotificationEventType } from "@prisma/client";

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
export function buildWhatsAppClickToChatUrl(phone: string, message: string): string {
  const digits = phone.replace(/\D/g, "");
  const normalized = digits.length === 10 ? `91${digits}` : digits;
  return `https://wa.me/${normalized}?text=${encodeURIComponent(message)}`;
}

export class WhatsAppLinkProvider implements NotificationProvider {
  public readonly channel: NotificationChannel = "WHATSAPP_LINK";
  public readonly enabled = true;

  async send(input: NotificationDispatchInput): Promise<NotificationDispatchResult> {
    if (!input.phone) {
      return { channel: this.channel, delivered: false, reason: "Missing customer phone" };
    }
    const externalUrl = buildWhatsAppClickToChatUrl(input.phone, input.message);
    return { channel: this.channel, delivered: true, externalUrl };
  }
}

export class WhatsAppCloudStubProvider implements NotificationProvider {
  public readonly channel: NotificationChannel = "WHATSAPP_CLOUD_API";
  public readonly enabled = false;

  async send(): Promise<NotificationDispatchResult> {
    return {
      channel: this.channel,
      delivered: false,
      reason: "Paid WhatsApp Cloud API adapter is disabled by default",
    };
  }
}

export class SmsStubProvider implements NotificationProvider {
  public readonly channel: NotificationChannel = "SMS";
  public readonly enabled = false;

  async send(): Promise<NotificationDispatchResult> {
    return {
      channel: this.channel,
      delivered: false,
      reason: "Paid SMS gateway adapter is disabled by default",
    };
  }
}
