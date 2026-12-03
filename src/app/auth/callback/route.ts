import { NextResponse, type NextRequest } from "next/server";
import { authClient } from "@/lib/auth";
import { isTeamEmail } from "@/lib/team";

export async function GET(req: NextRequest) {
  const code = req.nextUrl.searchParams.get("code");
  const n = req.nextUrl.searchParams.get("next") ?? "/report";
  const next = n.startsWith("/") && !n.startsWith("//") ? n : "/report";
  const db = await authClient();
  if (code) {
    const { data, error } = await db.auth.exchangeCodeForSession(code);
    if (!error && isTeamEmail(data.user?.email)) return NextResponse.redirect(new URL(next, req.url));
    if (!error) await db.auth.signOut();
  }
  return NextResponse.redirect(new URL(`/login?denied=1`, req.url));
}
