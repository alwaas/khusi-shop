import { cookies } from "next/headers";
import {
  getOptionalSessionUser,
  revokeSessionByToken,
  SESSION_COOKIE_NAME,
  verifySameOrigin,
} from "@/server/auth";
import { jsonError, jsonOk } from "@/server/errors";
import { writeAuditLog } from "@/server/audit";

export async function POST() {
  try {
    await verifySameOrigin();
    const user = await getOptionalSessionUser();
    const cookieStore = await cookies();
    const token = cookieStore.get(SESSION_COOKIE_NAME)?.value;

    if (token) {
      await revokeSessionByToken(token);
    }

    if (user) {
      await writeAuditLog({
        branchId: user.branchId,
        actorUserId: user.id,
        action: "USER_LOGOUT",
        entityType: "USER",
        entityId: user.id,
      });
    }

    const res = jsonOk({ success: true });
    res.cookies.set(SESSION_COOKIE_NAME, "", {
      httpOnly: true,
      sameSite: "lax",
      path: "/",
      expires: new Date(0),
    });
    return res;
  } catch (err) {
    return jsonError(err);
  }
}
