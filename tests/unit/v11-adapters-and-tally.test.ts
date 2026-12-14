import crypto from "crypto";
import { describe, it, expect, afterEach, vi } from "vitest";
import { buildTallyVouchersXml, escapeXml } from "@/server/services/tally.service";
import { CashfreeStubProvider, RazorpayStubProvider } from "@/server/adapters/payment";
import { SmsStubProvider, WhatsAppCloudStubProvider } from "@/server/adapters/notification";

describe("UNIT-V11-TALLY-01: Tally Prime XML Voucher Export", () => {
  it("escapes XML special characters and formats exact sales & purchase vouchers", () => {
    expect(escapeXml(`Suresh & "Sons" <Ltd>`)).toBe("Suresh &amp; &quot;Sons&quot; &lt;Ltd&gt;");

    const xml = buildTallyVouchersXml({
      companyName: "Khusi & Co",
      sales: [
        {
          invoiceNumber: "INV/26-27/00001",
          createdAt: new Date("2026-12-14T10:00:00Z"),
          customerName: "Suresh & Sons",
          taxablePaise: 10000n,
          cgstPaise: 900n,
          sgstPaise: 900n,
          igstPaise: 0n,
          grandTotalPaise: 11800n,
        },
      ],
      purchases: [
        {
          supplierInvNo: "SUP-01",
          purchaseDate: new Date("2026-12-10T10:00:00Z"),
          supplierName: "Gaffar Hub",
          subtotalPaise: 50000n,
          gstPaise: 9000n,
          grandTotalPaise: 59000n,
        },
      ],
    });

    expect(xml).toContain("<SVCURRENTCOMPANY>Khusi &amp; Co</SVCURRENTCOMPANY>");
    expect(xml).toContain("<VOUCHERNUMBER>INV/26-27/00001</VOUCHERNUMBER>");
    expect(xml).toContain("<AMOUNT>-118.00</AMOUNT>");
    expect(xml).toContain("<LEDGERNAME>Output CGST</LEDGERNAME>");
    expect(xml).toContain("<VOUCHERTYPENAME>Purchase</VOUCHERTYPENAME>");
    expect(xml).toContain("<LEDGERNAME>Input GST</LEDGERNAME>");
  });
});

describe("UNIT-V11-ADAPTERS-01: Payment HMAC Webhooks & Notification Adapters", () => {
  const origEnv = { ...process.env };

  afterEach(() => {
    process.env = { ...origEnv };
    vi.restoreAllMocks();
  });

  it("verifies Razorpay and Cashfree HMAC-SHA256 webhook signatures cleanly", () => {
    process.env.RAZORPAY_WEBHOOK_SECRET = "rzp_test_secret";
    const rzpBody = JSON.stringify({
      payload: {
        payment: {
          entity: {
            amount: 50000,
            notes: { internalPaymentId: "pay_123" },
            acquirer_data: { rrn: "123456789012" },
          },
        },
      },
    });
    const rzpSig = crypto
      .createHmac("sha256", "rzp_test_secret")
      .update(rzpBody)
      .digest("hex");

    const rzp = new RazorpayStubProvider();
    expect(rzp.verifyWebhookSignature(rzpBody, rzpSig)).toEqual({
      valid: true,
      provider: "razorpay",
      paymentId: "pay_123",
      utrReference: "123456789012",
      amountPaise: 50000n,
    });
    expect(rzp.verifyWebhookSignature(rzpBody, "bad_sig").valid).toBe(false);

    process.env.CASHFREE_SECRET_KEY = "cf_test_secret";
    const ts = "1700000000";
    const cfBody = JSON.stringify({
      data: {
        order: { order_tags: { internalPaymentId: "pay_456" } },
        payment: { bank_reference: "CFUTR99", payment_amount: 250.5 },
      },
    });
    const cfSig = crypto
      .createHmac("sha256", "cf_test_secret")
      .update(`${ts}${cfBody}`)
      .digest("base64");

    const cf = new CashfreeStubProvider();
    expect(cf.verifyWebhookSignature(cfBody, ts, cfSig)).toEqual({
      valid: true,
      provider: "cashfree",
      paymentId: "pay_456",
      utrReference: "CFUTR99",
      amountPaise: 25050n,
    });
  });

  it("dispatches WhatsApp Cloud API & SMS only when env credentials are explicitly configured", async () => {
    delete process.env.WHATSAPP_PHONE_NUMBER_ID;
    delete process.env.WHATSAPP_ACCESS_TOKEN;
    delete process.env.SMS_API_URL;
    delete process.env.SMS_API_KEY;

    const waDisabled = new WhatsAppCloudStubProvider();
    expect(waDisabled.enabled).toBe(false);
    expect((await waDisabled.send({ branchId: "b1", phone: "9839100001", eventType: "PAYMENT_DUE", title: "T", message: "M" })).delivered).toBe(false);

    process.env.WHATSAPP_PHONE_NUMBER_ID = "12345";
    process.env.WHATSAPP_ACCESS_TOKEN = "token_abc";
    process.env.SMS_API_URL = "https://sms.example.local/send";
    process.env.SMS_API_KEY = "sms_key";

    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response(JSON.stringify({ messages: [{ id: "wamid.1" }] }), { status: 200 }))
    );

    const waEnabled = new WhatsAppCloudStubProvider();
    expect(waEnabled.enabled).toBe(true);
    const waRes = await waEnabled.send({
      branchId: "b1",
      phone: "9839100001",
      eventType: "PAYMENT_DUE",
      title: "Due",
      message: "Pay ₹100",
    });
    expect(waRes.delivered).toBe(true);
    expect(waRes.providerMessageId).toBe("wamid.1");

    const smsEnabled = new SmsStubProvider();
    expect(smsEnabled.enabled).toBe(true);
    const smsRes = await smsEnabled.send({
      branchId: "b1",
      phone: "9839100001",
      eventType: "PAYMENT_DUE",
      title: "Due",
      message: "Pay ₹100",
    });
    expect(smsRes.delivered).toBe(true);
  });
});
