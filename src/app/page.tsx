import Link from "next/link";
import { latestFeed, stats } from "@/lib/data";
import { CountUp } from "./count-up";
import { AdvisoryRow, ago, fmtDate, SchemaNote, Severity } from "./ui";

export const revalidate = 300;

export default async function Home() {
  const [s, feed] = await Promise.all([stats(), latestFeed(30)]);
  const lead = feed.data[0];
  return (
    <>
      {/* Full-width intro band: scrolls away (and fades) as the feed comes up under it. */}
      <section className="hero">
        <div className="hero-grid">
          <div className="hero-intro">
            <div className="eyebrow rise" style={{ "--d": 0 } as React.CSSProperties}>
              Printer &amp; MFP security index
            </div>
            <h1 className="hero-title rise" style={{ "--d": 1 } as React.CSSProperties}>
              Print Security
            </h1>
            <p className="lede rise" style={{ "--d": 2 } as React.CSSProperties}>
              New vendor advisories, matched to the models we track, updated daily.
            </p>
            <div className="hero-actions rise" style={{ "--d": 3 } as React.CSSProperties}>
              <Link className="btn solid" href="/models">
                Search models
              </Link>
              <Link className="btn" href="/advisories">
                All advisories
              </Link>
            </div>
          </div>

          {lead && (
            <div className="hero-lead rise" style={{ "--d": 3 } as React.CSSProperties}>
              <div className="eyebrow">Latest · {fmtDate(lead.published_at)}</div>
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
                {lead.vendor} — {lead.vendor_id}
              </div>
              {lead.cvss != null && (
                <>
                  <div className="bar grow" style={{ marginTop: 18 }}>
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
        </div>

        <dl className="stats rise" style={{ "--d": 4 } as React.CSSProperties}>
          <div>
            <dt>Models tracked</dt>
            <dd>
              <CountUp value={s.catalogModels} />
            </dd>
          </div>
          <div>
            <dt>With security data</dt>
            <dd>
              <CountUp value={s.modelsWithSecurity} />
            </dd>
          </div>
          <div>
            <dt>Advisories</dt>
            <dd>
              <CountUp value={s.advisories} />
              <small> / {s.vendors.length} makes</small>
            </dd>
          </div>
          <div>
            <dt>CVEs</dt>
            <dd>
              <CountUp value={s.cves} />
            </dd>
          </div>
          <div>
            <dt>Known exploited</dt>
            <dd>
              <CountUp value={s.kevCves} />
            </dd>
          </div>
          <div>
            <dt>Last update</dt>
            <dd>
              <Link href="/sources">{ago(s.lastSuccess)}</Link>
            </dd>
          </div>
        </dl>
      </section>

      <div className="two home-body">
        <section>
          <div className="panel-h sticky-h">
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

        {s.vendors.length > 0 && (
          <aside className="side-sticky">
            <div className="panel-h">
              <h2>By manufacturer</h2>
            </div>
            <dl className="kv top-rule">
              {s.vendors.slice(0, 14).map((v) => (
                <div key={v.vendor} style={{ display: "contents" }}>
                  <dt style={{ textTransform: "none", letterSpacing: 0, fontSize: 13, color: "var(--ink-2)" }}>
                    <Link href={`/advisories?vendor=${encodeURIComponent(v.vendor)}`}>{v.vendor}</Link>
                  </dt>
                  <dd className="mono">{v.n}</dd>
                </div>
              ))}
            </dl>
          </aside>
        )}
      </div>
    </>
  );
}
