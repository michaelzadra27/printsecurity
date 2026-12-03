import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import type { Metadata } from "next";
import { advisoriesForModel, displayName, lifecycleFor, modelByKey, modelScore, securityFor } from "@/lib/data";
import { AdvisoryRow, fmtDate, Grade } from "../../ui";

export const revalidate = 300;

type Props = { params: Promise<{ key: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const m = await modelByKey((await params).key);
  return { title: m ? displayName(m) : "Model" };
}

const yesNo = (b: boolean | null | undefined) => (b == null ? "—" : b ? "Yes" : "No");
const cap = (s: string | null | undefined) => (s ? s.charAt(0).toUpperCase() + s.slice(1).replace(/_/g, " ") : "—");

export default async function ModelPage({ params }: Props) {
  const key = decodeURIComponent((await params).key).toUpperCase();
  const m = await modelByKey(key);
  if (!m) notFound();
  if (m.canonical_key !== key) redirect(`/models/${m.canonical_key}`); // merged in ModelMaster

  const [adv, sec, lifecycle] = await Promise.all([advisoriesForModel(m.canonical_key), securityFor([m.canonical_key]), lifecycleFor(m.canonical_key)]);
  // One row per advisory: a model often appears under several names in one bulletin (HP's "CDK LS M608"
  // and "HP LaserJet M608"), so names and fixed versions are merged.
  const uniq = (xs: (string | null)[]) => [...new Map(xs.filter((x): x is string => !!x).map((x) => [x.toUpperCase(), x])).values()];
  const groups = new Map<string, typeof adv.data>();
  for (const a of adv.data) groups.set(a.id, [...(groups.get(a.id) ?? []), a]);
  const uniqueAdv = [...groups.values()].map((g) => ({
    ...g[0],
    names: uniq(g.map((a) => a.product_text)),
    affected: uniq(g.map((a) => a.affected_versions)),
    fixed: uniq(g.flatMap((a) => (a.fixed_version ?? "").split(" or "))),
  }));
  const s = modelScore(m, sec.get(m.canonical_key), uniqueAdv);

  return (
    <div className="split">
      <section className="pane">
        <div>
          <div className="crumb">
            <Link href="/models">Models</Link> / {m.canonical_key}
          </div>
          <h1>{displayName(m)}</h1>
          <p className="sub">
            {[m.manufacturer, m.color_capability ? cap(m.color_capability) : null, m.device_class ?? m.device_type, m.speed_ppm ? `${m.speed_ppm} ppm` : null, m.max_paper_size]
              .filter(Boolean)
              .join(" · ")}
          </p>
        </div>

        <div style={{ marginTop: 40 }}>
          <section className="panel">
            <div className="panel-h">
              <h2>Security score</h2>
              <span className="meta">method {s.method}</span>
            </div>
            <div className="scorecard">
              <div style={{ textAlign: "center" }}>
                <Grade g={s.rated ? s.grade : null} lg />
                <div className="mono" style={{ marginTop: 8, color: "var(--ink-2)" }}>{s.rated ? `${s.score} / 100` : "Not rated"}</div>
              </div>
              <div className="pillars">
                <div className="pillar">
                  <span>Lifecycle</span>
                  <div className="bar">
                    <span style={{ width: `${s.lifecycle ?? 0}%`, background: s.lifecycle === undefined ? "transparent" : undefined }} />
                  </div>
                  <span className="num">{s.lifecycle ?? "—"}</span>
                </div>
                <div className="pillar">
                  <span>Vulnerability</span>
                  <div className="bar">
                    <span style={{ width: `${s.vulnerability}%` }} />
                  </div>
                  <span className="num">{s.vulnerability}</span>
                </div>
                <div style={{ color: "var(--ink-3)", fontSize: 12 }}>
                  {s.lifecycleNote}
                  {s.lifecycleSource !== "none" && ` (${s.lifecycleSource})`}. Vulnerability assumes no firmware updates were applied; a customer report checks each device&apos;s actual firmware.
                </div>
              </div>
            </div>
          </section>

          <section className="panel">
            <div className="panel-h">
              <h2>Advisories affecting this model</h2>
              <span className="meta">{uniqueAdv.length}</span>
            </div>
            {uniqueAdv.length ? (
              <ul className="list">
                {uniqueAdv.map((a) => (
                  <AdvisoryRow
                    key={a.id}
                    a={a}
                    extra={
                      <>
                        <span>
                          as {a.names.slice(0, 3).map((n) => `“${n}”`).join(", ")}
                          {a.names.length > 3 && ` +${a.names.length - 3}`}
                        </span>
                        {a.affected.length > 0 && <span>affected {a.affected.join(", ")}</span>}
                        {a.fixed.length > 0 && <span className="pill ok">fixed in {a.fixed.join(" or ")}</span>}
                      </>
                    }
                  />
                ))}
              </ul>
            ) : (
              <div className="empty">No advisories matched to this model.</div>
            )}
          </section>
        </div>
      </section>

      <aside className="pane aside">
          <section className="panel">
            <div className="panel-h">
              <h2>Device</h2>
            </div>
            <dl className="kv">
              <dt>Manufacturer</dt>
              <dd>{m.manufacturer ?? "—"}</dd>
              <dt>Model</dt>
              <dd>{m.model ?? "—"}</dd>
              {m.line && (
                <>
                  <dt>Line</dt>
                  <dd>{m.line}</dd>
                </>
              )}
              <dt>Type</dt>
              <dd>{cap(m.device_class ?? m.device_type)}</dd>
              <dt>Color</dt>
              <dd>{cap(m.color_capability)}</dd>
              <dt>Technology</dt>
              <dd>{cap(m.technology)}</dd>
              <dt>Speed</dt>
              <dd>{m.speed_ppm ? `${m.speed_ppm} ppm` : "—"}</dd>
              <dt>Max paper</dt>
              <dd>{m.max_paper_size ?? "—"}</dd>
              <dt>Fax / Wi-Fi / NFC</dt>
              <dd>
                {yesNo(m.fax_capable)} / {yesNo(m.has_wifi)} / {yesNo(m.has_nfc)}
              </dd>
              <dt>Introduced</dt>
              <dd>{fmtDate(m.intro_date)}</dd>
              <dt>Status</dt>
              <dd>{cap(m.manufacturing_status)}</dd>
              <dt>Discontinued</dt>
              <dd>{fmtDate(m.discontinued_date)}</dd>
              <dt>Category</dt>
              <dd>{cap(m.category)}</dd>
            </dl>
          </section>
          <section className="panel">
            <div className="panel-h">
              <h2>End of support</h2>
            </div>
            <dl className="kv">
              {lifecycle.map((l) => (
                <div key={`${l.kind}${l.date}`} style={{ display: "contents" }}>
                  <dt>{cap(l.kind)}</dt>
                  <dd>
                    {fmtDate(l.date)}{" "}
                    {l.source_url?.startsWith("http") ? (
                      <a href={l.source_url} target="_blank" rel="noreferrer">source</a>
                    ) : l.provenance === "udca" ? (
                      <span style={{ color: "var(--ink-3)" }}>(UDCA)</span>
                    ) : null}
                  </dd>
                </div>
              ))}
              <dt>Estimated</dt>
              <dd>{m.estimated_end_of_support ? `${fmtDate(m.estimated_end_of_support)} (from device specs)` : "—"}</dd>
            </dl>
          </section>
      </aside>
    </div>
  );
}
