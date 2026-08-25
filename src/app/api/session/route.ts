import { z } from "zod";
import { handleRoute, jsonOk, readJson } from "@/lib/logger";
import { listUsers } from "@/lib/repo";
import { getSessionUser, SESSION_COOKIE } from "@/lib/session";
import { badRequest } from "@/lib/errors";

export const dynamic = "force-dynamic";

export async function GET(): Promise<Response> {
  return handleRoute(new Request("http://local/session"), async () => {
    void readJson;
    void z;
    const user = await getSessionUser();
    const users = await listUsers();
    return jsonOk({ user, users });
  });
}

const BodySchema = z.object({ userId: z.string().uuid() });

export async function POST(req: Request): Promise<Response> {
  return handleRoute(req, async () => {
    const { userId } = BodySchema.parse(await req.json());
    const users = await listUsers();
    const user = users.find((u) => u.id === userId);
    if (!user) throw badRequest("Unknown userId");
    const res = jsonOk({ user });
    res.headers.append(
      "Set-Cookie",
      `${SESSION_COOKIE}=${user.id}; Path=/; HttpOnly; SameSite=Lax; Max-Age=604800`,
    );
    return res;
  });
}

export async function DELETE(req: Request): Promise<Response> {
  return handleRoute(req, async () => {
    const res = jsonOk({ ok: true });
    res.headers.append("Set-Cookie", `${SESSION_COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0`);
    return res;
  });
}
