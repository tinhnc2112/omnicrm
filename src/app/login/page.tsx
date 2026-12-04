import { redirect } from "next/navigation";
import { cookies } from "next/headers";
import { SESSION_COOKIE, verifySession, getAllowedEmails } from "@/lib/authToken";
import LoginForm from "./LoginForm";

export const metadata = { title: "Đăng nhập - OmniCRM" };

export default async function LoginPage() {
  const session = await verifySession((await cookies()).get(SESSION_COOKIE)?.value);
  if (session) redirect("/conversations");
  const allowed = getAllowedEmails();
  return <LoginForm defaultEmail={allowed[0] || ""} />;
}
