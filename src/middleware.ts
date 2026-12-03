// Customer report pages and their API sit behind team sign-in. Everything else stays public.
import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { devBypass, isTeamEmail } from "@/lib/team";

export async function middleware(req: NextRequest) {
  if (devBypass()) return NextResponse.next();
  let res = NextResponse.next({ request: req });
  const db = createServerClient(process.env.SUPABASE_URL!, process.env.SUPABASE_ANON_KEY!, {
    cookies: {
      getAll: () => req.cookies.getAll(),
      setAll: (all) => {
        for (const { name, value } of all) req.cookies.set(name, value);
        res = NextResponse.next({ request: req });
        for (const { name, value, options } of all) res.cookies.set(name, value, options);
      },
    },
  });
  const { data } = await db.auth.getUser();
  if (isTeamEmail(data.user?.email)) return res;
  if (req.nextUrl.pathname.startsWith("/api/")) return NextResponse.json({ error: "Sign in required" }, { status: 401 });
  const url = req.nextUrl.clone();
  url.pathname = "/login";
  url.search = `?next=${encodeURIComponent(req.nextUrl.pathname)}`;
  return NextResponse.redirect(url);
}

export const config = { matcher: ["/report/:path*", "/api/report/:path*"] };
