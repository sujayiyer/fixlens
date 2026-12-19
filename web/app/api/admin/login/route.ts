// POST form {token} → sets the admin cookie and redirects to /admin/metrics.
import { ADMIN_COOKIE, adminCookieValue, isValidToken } from "@/lib/admin";

export async function POST(req: Request) {
  const form = await req.formData().catch(() => null);
  const token = String(form?.get("token") ?? "");
  const target = new URL("/admin/metrics", req.url);
  if (!isValidToken(token)) {
    target.searchParams.set("error", "1");
    return Response.redirect(target, 303);
  }
  const secure = target.protocol === "https:" ? "; Secure" : "";
  return new Response(null, {
    status: 303,
    headers: {
      location: target.pathname,
      "set-cookie": `${ADMIN_COOKIE}=${adminCookieValue()}; Path=/admin; HttpOnly; SameSite=Strict; Max-Age=604800${secure}`,
    },
  });
}
