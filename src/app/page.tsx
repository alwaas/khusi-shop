import { redirect } from "next/navigation";
import { getOptionalSessionUser } from "@/server/auth";

export default async function HomePage() {
  const user = await getOptionalSessionUser();
  if (!user) {
    redirect("/login");
  }
  if (user.roleCode === "CUSTOMER") {
    redirect("/portal");
  }
  redirect("/dashboard");
}
