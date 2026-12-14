import { requireSessionUser } from "@/server/auth";
import { jsonError, jsonOk } from "@/server/errors";

export async function GET() {
  try {
    const user = await requireSessionUser();
    return jsonOk({ user });
  } catch (err) {
    return jsonError(err);
  }
}
