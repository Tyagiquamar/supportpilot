import LoginClient from "./LoginClient";
import { listUsers } from "@/lib/repo";

export const dynamic = "force-dynamic";

export default async function LoginPage() {
  const users = await listUsers();
  return <LoginClient users={users} />;
}
