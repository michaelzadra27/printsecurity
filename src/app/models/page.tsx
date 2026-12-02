import Link from "next/link";
import type { Metadata } from "next";
import { displayName, modelsByKeys, mostAffectedModels, searchModels, securityFor, type CatalogModel, type ModelSecurityRow } from "@/lib/data";
import { scoreModel } from "@/score/model";
import { fmtDate, Grade, SchemaNote, Severity } from "../ui";

export const revalidate = 300;
export const metadata: Metadata = { title: "Models" };

function quickScore(m: CatalogModel, s?: ModelSecurityRow) {
  // List view: one synthetic advisory standing for the worst one. The detail page scores every advisory.
  const worst = s && s.advisories > 0 ? [{ cvss: s.worst_cvss, severity: null, kev: s.kev, epss: s.max_epss }] : [];
  return scoreModel({ endOfSupport: s?.end_of_support ?? m.estimated_end_of_support, advisories: worst });
}

function ModelTable({ models, sec }: { models: CatalogModel[]; sec: Map<string, ModelSecurityRow> }) {
  return (
    <table className="t">
      <thead>
        <tr>
          <th style={{ width: 54 }}>Score</th>
          <th>Model</th>
          <th>Type</th>
          <th className="num">Advisories</th>
          <th>Worst</th>
          <th>End of support</th>
        </tr>
      </thead>
      <tbody>
        {models.map((m) => {
          const s = sec.get(m.canonical_key);
          const sc = quickScore(m, s);
          const eos = s?.end_of_support ?? m.estimated_end_of_support;
          return (
            <tr key={m.canonical_key}>
              <td>
                <Grade g={sc.grade} />
              </td>
              <td>
                <Link href={`/models/${m.canonical_key}`} style={{ fontWeight: 600 }}>
                  {displayName(m)}
                </Link>
                <div className="mono" style={{ color: "var(--ink-3)" }}>
                  {m.canonical_key} · {m.manufacturer}
                </div>
              </td>
              <td>{[m.color_capability, m.device_class ?? m.device_type].filter(Boolean).join(" ") || "—"}</td>
              <td className="num">{s?.advisories ?? 0}</td>
              <td>{s && s.advisories > 0 ? <Severity s={null} cvss={s.worst_cvss} /> : "—"}</td>
              <td>
                {eos ? (eos < new Date().toISOString() ? <span className="pill Critical">Ended {fmtDate(eos)}</span> : fmtDate(eos)) : "—"}
              </td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

export default async function Models({ searchParams }: { searchParams: Promise<{ q?: string }> }) {
  const { q = "" } = await searchParams;
  let models: CatalogModel[] = [];
  let schemaMissing = false;
  let title: string;
  if (q.trim()) {
    models = (await searchModels(q)).data;
    title = `${models.length}${models.length === 60 ? "+" : ""} model${models.length === 1 ? "" : "s"} matching “${q}”`;
  } else {
    const top = await mostAffectedModels(40);
    schemaMissing = !!top.schemaMissing;
    const cat = await modelsByKeys(top.data.map((r) => r.model_key));
    const order = new Map(top.data.map((r, i) => [r.model_key, i]));
    models = cat.sort((a, b) => (order.get(a.canonical_key) ?? 0) - (order.get(b.canonical_key) ?? 0));
    title = "Models with the most advisories";
  }
  const sec = await securityFor(models.map((m) => m.canonical_key));

  return (
    <>
      <div className="head">
        <div>
          <h1>Models</h1>
          <p className="sub">Search every model in the catalog for its security record: advisories, known-exploited flaws, end of support and a model-level score.</p>
        </div>
      </div>
      <form className="search" action="/models">
        <input name="q" defaultValue={q} placeholder="Model name or number, e.g. imageRUNNER C5535, bizhub 458e, M607" aria-label="Search models" autoFocus />
        <button className="btn">Search</button>
      </form>
      {schemaMissing && <SchemaNote />}
      <section className="panel">
        <div className="panel-h">
          <h2>{title}</h2>
          <span className="meta">Score = lifecycle and known vulnerabilities, assuming firmware was never updated</span>
        </div>
        {models.length ? <ModelTable models={models} sec={sec} /> : <div className="empty">{q ? "No models match." : "No model has security data yet."}</div>}
      </section>
    </>
  );
}
