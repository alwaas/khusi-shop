import { requireSessionUser } from "@/server/auth";
import { jsonError, jsonOk } from "@/server/errors";
import { requireShopStaff } from "@/server/rbac";
import { getNotificationAdapterStatuses } from "@/server/adapters/notification";
import { getPaymentAdapterStatuses } from "@/server/adapters/payment";

export async function GET() {
  try {
    const user = await requireSessionUser();
    requireShopStaff(user);
    return jsonOk({
      notificationAdapters: getNotificationAdapterStatuses(),
      paymentAdapters: getPaymentAdapterStatuses(),
    });
  } catch (err) {
    return jsonError(err);
  }
}
