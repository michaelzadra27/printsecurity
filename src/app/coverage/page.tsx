import type { Metadata } from "next";
import { loadCoverage, type CoverageItem, type CoverageStatus } from "@/lib/coverage";
import { publicDb } from "@/lib/supabase";
import { fmtDate, nf } from "../ui";

export const revalidate = 300;
export const metadata: Metadata = { title: "Coverage" };

const STATUS: Record<CoverageStatus, { label: string; cls: string; hint: string }> = {
  models: { label: "Models linked", cls: "ok", hint: "We know which models it affects" },
  listed: { label: "No models", cls: "Medium", hint: "We have the advisory but not its model list: needs a knowledge file" },
  missing: { label: "Missing", cls: "Critical", hint: "On the vendor's list but not in our data" },
};

const pct = (n: number, d: number) => (d ? `${Math.round((n / d) * 100)}%` : "—");

export default async function CoveragePage() {
  const cov = await loadCoverage(publicDb());
  const gaps = cov.items.filter((i) => i.kind !== "software" && i.status !== "models");
  const software = cov.items.filter((i) => i.kind === "software");
  const indexed = cov.vendors.filter((v) => v.index);
  const tot = indexed.reduce((t, v) => ({ device: t.device + v.index!.device, models: t.models + v.index!.models, missing: t.missing + v.index!.missing }), { device: 0, models: 0, missing: 0 });

  return (
    <>
      <div className="head">
        <div>
          <h1>Coverage</h1>
          <p className="sub">
            Every advisory each vendor lists on its own security page, checked against what we&apos;ve loaded. An advisory counts as covered once we know which models it
            affects. The vendor lists are re-read every day, so a new advisory shows up here as a gap until someone writes its knowledge file.
          </p>
        </div>
      </div>
      {cov.indexMissing && (
        <div className="note warn">
          The vendor index table isn&apos;t installed yet. Run <span className="mono">supabase/migrations/0005_vendor_index.sql</span>, then{" "}
          <span className="mono">npm run fetch -- --only=vendor-index</span>.
        </div>
      )}

      {indexed.length > 0 && (
        <dl className="stats" style={{ marginBottom: 16 }}>
          <div>
            <dt>Vendor advisories</dt>
            <dd>{nf(tot.device)}</dd>
          </div>
          <div>
            <dt>Models linked</dt>
            <dd>
              {nf(tot.models)} <small>{pct(tot.models, tot.device)}</small>
            </dd>
          </div>
          <div>
            <dt>Gaps</dt>
            <dd>{nf(gaps.length)}</dd>
          </div>
          <div>
            <dt>Not in our data</dt>
            <dd>{nf(tot.missing)}</dd>
          </div>
          <div>
            <dt>Vendors checked</dt>
            <dd>{indexed.length}</dd>
          </div>
          <div>
            <dt>Software only</dt>
            <dd>{nf(software.length)}</dd>
          </div>
        </dl>
      )}

      <section className="panel" style={{ marginBottom: 16 }}>
        <div className="panel-h">
          <h2>By vendor</h2>
        </div>
        <table className="t">
          <thead>
            <tr>
              <th>Vendor</th>
              <th className="num">On vendor&apos;s list</th>
              <th className="num">Models linked</th>
              <th className="num">No models</th>
              <th className="num">Missing</th>
              <th>Vendor&apos;s newest</th>
              <th className="num">Our advisories</th>
              <th className="num">With models</th>
              <th className="num">With fixed firmware</th>
              <th>Our newest</th>
            </tr>
          </thead>
          <tbody>
            {cov.vendors.map((v) => (
              <tr key={v.vendor}>
                <td style={{ fontWeight: 600 }}>{v.vendor}</td>
                {v.index ? (
                  <>
                    <td className="num">{v.index.device}</td>
                    <td className="num">
                      {v.index.models} <span style={{ color: "var(--ink-3)" }}>{pct(v.index.models, v.index.device)}</span>
                    </td>
                    <td className="num">{v.index.listed || "—"}</td>
                    <td className="num" style={v.index.missing ? { color: "var(--crit)" } : undefined}>
                      {v.index.missing || "—"}
                    </td>
                    <td>{fmtDate(v.index.newest)}</td>
                  </>
                ) : (
                  <td colSpan={5} style={{ color: "var(--ink-3)", fontSize: 13 }}>
                    {["HP", "Xerox", "Ricoh"].includes(v.vendor)
                      ? "Vendor feed is the list (loaded daily)"
                      : cov.items.length
                        ? "No vendor list scraped: JVN and the CVE List only"
                        : "Vendor list not loaded yet"}
                  </td>
                )}
                <td className="num">{v.db.advisories}</td>
                <td className="num">
                  {v.db.withModels} <span style={{ color: "var(--ink-3)" }}>{pct(v.db.withModels, v.db.advisories)}</span>
                </td>
                <td className="num">{v.db.withFix || "—"}</td>
                <td>{fmtDate(v.db.newest)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>

      <section className="panel" style={{ marginBottom: 16 }}>
        <div className="panel-h">
          <h2>Gaps to fill ({gaps.length})</h2>
        </div>
        {gaps.length ? <Items items={gaps} /> : <div className="empty">{cov.items.length ? "Nothing outstanding." : "Vendor lists not loaded yet."}</div>}
      </section>

      <section className="panel">
        <div className="panel-h">
          <h2>Software-only advisories ({software.length})</h2>
        </div>
        <p className="sub" style={{ margin: "0 0 10px" }}>
          Drivers, phone apps and server software. Listed for completeness; they don&apos;t affect a device&apos;s firmware status.
        </p>
        {software.length ? <Items items={software} /> : <div className="empty">{cov.items.length ? "None." : "Vendor lists not loaded yet."}</div>}
      </section>
    </>
  );
}

function Items({ items }: { items: CoverageItem[] }) {
  return (
    <table className="t">
      <thead>
        <tr>
          <th>Vendor</th>
          <th>Advisory</th>
          <th>Published</th>
          <th>CVEs</th>
          <th>Status</th>
        </tr>
      </thead>
      <tbody>
        {items.map((i) => (
          <tr key={`${i.vendor}|${i.ref}`}>
            <td>{i.vendor}</td>
            <td>
              <a href={i.url} target="_blank" rel="noreferrer" style={{ fontWeight: 600 }}>
                {i.title}
              </a>
              <div className="mono" style={{ color: "var(--ink-3)", fontSize: 12 }}>
                {i.ref}
                {i.kind === "unclear" && " · may not be a device advisory"}
              </div>
            </td>
            <td>{fmtDate(i.published_at)}</td>
            <td className="mono" style={{ fontSize: 12 }}>
              {i.cves.slice(0, 3).join(" ")}
              {i.cves.length > 3 && ` +${i.cves.length - 3}`}
            </td>
            <td>
              <span className={`pill ${STATUS[i.status].cls}`} title={STATUS[i.status].hint}>
                {STATUS[i.status].label}
              </span>
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
