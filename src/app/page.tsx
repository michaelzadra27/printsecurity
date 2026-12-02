import Link from "next/link";
import { latestFeed, stats } from "@/lib/data";
import { AdvisoryRow, ago, fmtDate, nf, SchemaNote, Severity } from "./ui";

export const revalidate = 300;

export default async function Home() {
  const [s, feed] = await Promise.all([stats(), latestFeed(30)]);
  const lead = feed.data[0];
  return (
    <div className="split">
      <section className="pane">
        <div className="panel-h" style={{ paddingTop: 0 }}>
          <h2>Latest advisories</h2>
          <Link className="meta" href="/advisories">
            All →
          </Link>
        </div>
        {s.schemaMissing && <SchemaNote />}
        {feed.data.length ? (
          <ul className="list">
            {feed.data.map((a) => (
              <AdvisoryRow key={a.id} a={a} />
            ))}
          </ul>
        ) : (
          <div className="empty">No advisories yet.</div>
        )}
      </section>

      <aside className="pane aside">
        <h1>Print Security</h1>
        <p className="lede">An index of printer and MFP security. New vendor advisories, matched to the models we track, updated daily.</p>

        {lead && (
          <div style={{ marginTop: 32, paddingTop: 22, borderTop: "1px solid var(--line)" }}>
            <div className="eyebrow">Latest</div>
            <div className="feature-title">
              {lead.url ? (
                <a href={lead.url} target="_blank" rel="noreferrer">
                  {lead.title}
                </a>
              ) : (
                lead.title
              )}{" "}
              <Severity s={lead.severity} cvss={lead.cvss} />
            </div>
            <div className="feature-meta">
              {lead.vendor} — {lead.vendor_id} · {fmtDate(lead.published_at)}
            </div>
            {lead.cvss != null && (
              <>
                <div className="bar" style={{ marginTop: 14 }}>
                  <span style={{ width: `${Number(lead.cvss) * 10}%` }} />
                </div>
                <div className="track">
                  <span>CVSS {Number(lead.cvss).toFixed(1)}</span>
                  <span>10.0</span>
                </div>
              </>
            )}
          </div>
        )}

        <dl className="kv top-rule" style={{ marginTop: 28 }}>
          <dt>Models tracked</dt>
          <dd>{nf(s.catalogModels)}</dd>
          <dt>With security data</dt>
          <dd>{nf(s.modelsWithSecurity)}</dd>
          <dt>Advisories</dt>
          <dd>
            {nf(s.advisories)} <span style={{ color: "var(--ink-3)" }}>/ {s.vendors.length} makes</span>
          </dd>
          <dt>CVEs</dt>
          <dd>{nf(s.cves)}</dd>
          <dt>Known exploited</dt>
          <dd>{nf(s.kevCves)}</dd>
          <dt>Last update</dt>
          <dd>
            <Link href="/sources">{ago(s.lastSuccess)}</Link>
          </dd>
        </dl>

        <Link className="btn block" href="/models">
          Search models
        </Link>

        {s.vendors.length > 0 && (
          <>
            <div className="eyebrow" style={{ marginTop: 40, paddingBottom: 6 }}>
              By manufacturer
            </div>
            <dl className="kv top-rule">
              {s.vendors.slice(0, 12).map((v) => (
                <div key={v.vendor} style={{ display: "contents" }}>
                  <dt style={{ textTransform: "none", letterSpacing: 0, fontSize: 13, color: "var(--ink-2)" }}>
                    <Link href={`/advisories?vendor=${encodeURIComponent(v.vendor)}`}>{v.vendor}</Link>
                  </dt>
                  <dd className="mono">{v.n}</dd>
                </div>
              ))}
            </dl>
          </>
        )}
      </aside>
    </div>
  );
}
