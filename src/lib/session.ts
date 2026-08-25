import { cookies } from "next/headers";
import { getUser } from "./repo";
import { can, type Capability, type Role } from "./rbac";
import type { User } from "./domain";
import { forbidden, unauthorized } from "./errors";

export const SESSION_COOKIE = "sp_session";

export async function getSessionUser(): Promise<User | null> {
  const store = await cookies();
  const id = store.get(SESSION_COOKIE)?.value;
  if (!id) return null;
  return getUser(id);
}

export async function requireUser(): Promise<User> {
  const user = await getSessionUser();
  if (!user) throw unauthorized();
  return user;
}

export async function requireCapability(cap: Capability): Promise<User> {
  const user = await requireUser();
  if (!can(user.role as Role, cap)) {
    throw forbidden(`Role '${user.role}' lacks capability '${cap}'`);
  }
  return user;
}
