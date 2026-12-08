// Small presentational pieces shared by the pages (server components).
import Link from "next/link";
import type { FeedItem } from "@/lib/data";

export const fmtDate = (s: string | null | undefined) =>
  s ? new Date(s).toLocaleDateString("en-US", { year: "numeric", month: "short", day: "numeric", timeZone: "UTC" }) : "—";

export const ago = (s: string | null | undefined) => {
  if (!s) return "never";
  const h = (Date.now() - Date.parse(s)) / 3600_000;
  if (h < 1) return `${Math.max(1, Math.round(h * 60))} min ago`;
  if (h < 48) return `${Math.round(h)} h ago`;
  return `${Math.round(h / 24)} days ago`;
};

export const nf = (n: number | null | undefined) => (n == null ? "—" : n.toLocaleString("en-US"));

export function Severity({ s, cvss }: { s: string | null; cvss?: number | null }) {
  if (!s && cvss == null) return null;
  s ??= cvss! >= 9 ? "Critical" : cvss! >= 7 ? "High" : cvss! >= 4 ? "Medium" : "Low";
  return (
    <span className={`pill ${s ?? "None"}`}>
      {s ?? "Rated"}
      {cvss != null ? ` ${Number(cvss).toFixed(1)}` : ""}
    </span>
  );
}

export function Grade({ g, lg }: { g?: string | null; lg?: boolean }) {
  return <span className={`grade ${g ?? "none"}${lg ? " lg" : ""}`}>{g ?? "–"}</span>;
}

export function AdvisoryRow({ a, extra }: { a: FeedItem; extra?: React.ReactNode }) {
  return (
    <li className="row">
      <div className="when">{fmtDate(a.published_at ?? a.first_seen_at)}</div>
      <div>
        <div className="t">
          {a.url ? (
            <a href={a.url} target="_blank" rel="noreferrer">
              {a.title}
            </a>
          ) : (
            a.title
          )}
        </div>
        <div className="m">
          <span className="vendor">{a.vendor}</span>
          <span className="mono">{a.vendor_id}</span>
          {a.cves.length > 0 && !(a.cves.length === 1 && a.cves[0] === a.vendor_id) && <span>{a.cves.length === 1 ? a.cves[0] : `${a.cves.length} CVEs`}</span>}
          {a.models_mapped > 0 && <span>{a.models_mapped} model{a.models_mapped === 1 ? "" : "s"} matched</span>}
          {extra}
        </div>
      </div>
      <div className="r">
        {a.kev && <span className="pill kev" title="On CISA's Known Exploited Vulnerabilities list">Exploited</span>}
        {a.max_epss != null && a.max_epss >= 0.1 && <span className="pill High" title="EPSS: probability of exploitation in the next 30 days">EPSS {Math.round(a.max_epss * 100)}%</span>}
        <Severity s={a.severity} cvss={a.cvss} />
      </div>
    </li>
  );
}

export function SchemaNote() {
  return (
    <div className="note warn">
      The security tables aren&apos;t installed yet. Run <span className="mono">supabase/migrations/0001_sec_schema.sql</span> in the Supabase SQL editor, then{" "}
      <span className="mono">npm run fetch -- --backfill</span>.
    </div>
  );
}

export function Nav({ current }: { current: string }) {
  const items: [string, string][] = [
    ["/", "Latest"],
    ["/models", "Models"],
    ["/advisories", "Advisories"],
    ["/sources", "Sources"],
    ["/coverage", "Coverage"],
    ["/method", "How we score"],
  ];
  return (
    <nav className="nav">
      {items.map(([href, label]) => (
        <Link key={href} href={href} aria-current={current === href ? "page" : undefined}>
          {label}
        </Link>
      ))}
    </nav>
  );
}
