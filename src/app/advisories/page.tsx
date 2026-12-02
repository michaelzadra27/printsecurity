import Link from "next/link";
import type { Metadata } from "next";
import { latestFeed, stats } from "@/lib/data";
import { AdvisoryRow, SchemaNote } from "../ui";

export const revalidate = 300;
export const metadata: Metadata = { title: "Advisories" };

const SEVERITIES = ["Critical", "High", "Medium", "Low"];

export default async function Advisories({ searchParams }: { searchParams: Promise<{ vendor?: string; severity?: string }> }) {
  const { vendor, severity } = await searchParams;
  const [s, feed] = await Promise.all([stats(), latestFeed(300, vendor, severity)]);
  const href = (v?: string, sev?: string) => {
    const p = new URLSearchParams();
    if (v) p.set("vendor", v);
    if (sev) p.set("severity", sev);
    const q = p.toString();
    return `/advisories${q ? `?${q}` : ""}`;
  };
  return (
    <>
      <div className="head">
        <div>
          <h1>Advisories</h1>
          <p className="sub">Every printer and MFP security advisory we track, newest first. Each links to the manufacturer&apos;s own notice.</p>
        </div>
      </div>
      {s.schemaMissing && <SchemaNote />}
      <div className="chips">
        <Link className="chip" href={href(undefined, severity)} aria-current={!vendor}>
          All makes
        </Link>
        {s.vendors.map((v) => (
          <Link key={v.vendor} className="chip" href={href(v.vendor, severity)} aria-current={vendor === v.vendor}>
            {v.vendor} · {v.n}
          </Link>
        ))}
      </div>
      <div className="chips">
        <Link className="chip" href={href(vendor)} aria-current={!severity}>
          Any severity
        </Link>
        {SEVERITIES.map((x) => (
          <Link key={x} className="chip" href={href(vendor, x)} aria-current={severity === x}>
            {x}
          </Link>
        ))}
      </div>
      <section className="panel">
        <div className="panel-h">
          <h2>{feed.data.length} advisories</h2>
          <span className="meta">{feed.data.length === 300 ? "showing the newest 300" : ""}</span>
        </div>
        {feed.data.length ? (
          <ul className="list">
            {feed.data.map((a) => (
              <AdvisoryRow key={a.id} a={a} />
            ))}
          </ul>
        ) : (
          <div className="empty">No advisories match.</div>
        )}
      </section>
    </>
  );
}
