import { requireSessionUser } from "@/server/auth";
import { jsonError, jsonOk } from "@/server/errors";
import { requireShopStaff } from "@/server/rbac";
import { getNotificationAdapterStatuses } from "@/server/adapters/notification";
import { getPaymentAdapterStatuses } from "@/server/adapters/payment";
import { getEinvoiceAdapterStatus } from "@/server/services/gst-filing.service";

export async function GET() {
  try {
    const user = await requireSessionUser();
    requireShopStaff(user);
    return jsonOk({
      notificationAdapters: getNotificationAdapterStatuses(),
      paymentAdapters: getPaymentAdapterStatuses(),
      einvoiceAdapters: [getEinvoiceAdapterStatus()],
    });
  } catch (err) {
    return jsonError(err);
  }
}
