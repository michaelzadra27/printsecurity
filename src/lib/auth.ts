import "server-only";
import { createServerClient } from "@supabase/ssr";
import { cookies } from "next/headers";
import { devBypass, isTeamEmail } from "./team";

/** Supabase client bound to the visitor's session cookies (sign-in only; data reads use publicDb). */
export async function authClient() {
  const jar = await cookies();
  return createServerClient(process.env.SUPABASE_URL!, process.env.SUPABASE_ANON_KEY!, {
    cookies: {
      getAll: () => jar.getAll(),
      setAll: (all) => {
        try {
          for (const { name, value, options } of all) jar.set(name, value, options);
        } catch {
          // Server components can't set cookies; middleware refreshes the session instead.
        }
      },
    },
  });
}

/** The signed-in team member's email, or null. */
export async function teamUser(): Promise<string | null> {
  if (devBypass()) return "dev@localhost";
  const { data } = await (await authClient()).auth.getUser();
  const email = data.user?.email ?? null;
  return isTeamEmail(email) ? email : null;
}
