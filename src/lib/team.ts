// Who may use the customer report: emails in TEAM_EMAILS, or any address at a domain in TEAM_DOMAINS.
// Both are comma-separated env vars. Empty both = nobody (fails closed).
const list = (v: string | undefined) =>
  (v ?? "")
    .split(",")
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);

export function isTeamEmail(email: string | null | undefined): boolean {
  const e = (email ?? "").trim().toLowerCase();
  if (!e.includes("@")) return false;
  if (list(process.env.TEAM_EMAILS).includes(e)) return true;
  return list(process.env.TEAM_DOMAINS).includes(e.split("@")[1]);
}

/** Local only: skip sign-in so the report can be worked on without email. Never honoured in production. */
export const devBypass = () => process.env.NODE_ENV !== "production" && process.env.AUTH_DEV_BYPASS === "1";
