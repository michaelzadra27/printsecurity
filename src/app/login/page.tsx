import type { Metadata } from "next";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { authClient, teamUser } from "@/lib/auth";
import { isTeamEmail } from "@/lib/team";

export const metadata: Metadata = { title: "Sign in" };

const safeNext = (n: unknown) => (typeof n === "string" && n.startsWith("/") && !n.startsWith("//") ? n : "/report");

async function sendLink(form: FormData) {
  "use server";
  const email = String(form.get("email") ?? "").trim().toLowerCase();
  const next = safeNext(form.get("next"));
  // Same answer either way, so the page doesn't reveal who is on the team.
  if (isTeamEmail(email)) {
    const h = await headers();
    const origin = h.get("origin") ?? `${h.get("x-forwarded-proto") ?? "http"}://${h.get("host")}`;
    const { error } = await (await authClient()).auth.signInWithOtp({
      email,
      options: { emailRedirectTo: `${origin}/auth/callback?next=${encodeURIComponent(next)}` },
    });
    if (error) redirect(`/login?next=${encodeURIComponent(next)}&error=${encodeURIComponent(error.message)}`);
  }
  redirect(`/login?sent=1&next=${encodeURIComponent(next)}`);
}

export default async function Login({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams;
  const next = safeNext(sp.next);
  if (await teamUser()) redirect(next);
  return (
    <section className="login">
      <div className="eyebrow">Customer assessments</div>
      <h1>Sign in</h1>
      {sp.sent ? (
        <p className="lede">If that address is on the team list, a sign-in link is on its way. Open it on this device.</p>
      ) : (
        <>
          <p className="lede">Enter your work email and we&apos;ll send a one-time sign-in link. Only the team can open customer reports.</p>
          <form action={sendLink} className="login-form">
            <input type="hidden" name="next" value={next} />
            <input name="email" type="email" required autoComplete="email" placeholder="you@company.com" aria-label="Work email" />
            <button className="btn solid" type="submit">
              Email me a link
            </button>
          </form>
        </>
      )}
      {sp.error && <p className="login-err">Couldn&apos;t send the link: {sp.error}</p>}
      {sp.denied && <p className="login-err">That account isn&apos;t on the team list.</p>}
    </section>
  );
}
