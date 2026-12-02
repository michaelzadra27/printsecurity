import type { Metadata } from "next";
import { recentRuns, sources } from "@/lib/data";
import { ago, fmtDate, SchemaNote } from "../ui";

export const revalidate = 120;
export const metadata: Metadata = { title: "Sources" };

const TIER = ["", "Structured feed", "Vendor web page", "Reviewed knowledge file"];

export default async function Sources() {
  const [src, runs] = await Promise.all([sources(), recentRuns(40)]);
  return (
    <>
      <div className="head">
        <div>
          <h1>Sources</h1>
          <p className="sub">
            Where the data comes from and when each feed last updated. Feeds are fetched by code every day; model lists from PDF-only advisories are extracted periodically and
            reviewed before they go live.
          </p>
        </div>
      </div>
      {src.schemaMissing && <SchemaNote />}
      <section className="panel" style={{ marginBottom: 16 }}>
        <table className="t">
          <thead>
            <tr>
              <th>Source</th>
              <th>Kind</th>
              <th>Last success</th>
              <th>Status</th>
            </tr>
          </thead>
          <tbody>
            {src.data.map((s) => (
              <tr key={s.id}>
                <td>
                  {s.url ? (
                    <a href={s.url} target="_blank" rel="noreferrer" style={{ fontWeight: 600 }}>
                      {s.name}
                    </a>
                  ) : (
                    <b>{s.name}</b>
                  )}
                  {s.notes && <div style={{ color: "var(--ink-3)", fontSize: 12.5 }}>{s.notes}</div>}
                </td>
                <td>{TIER[s.tier] ?? s.tier}</td>
                <td title={s.last_success_at ?? ""}>{ago(s.last_success_at)}</td>
                <td>{s.last_error ? <span className="pill Critical" title={s.last_error}>Failing</span> : s.last_success_at ? <span className="pill ok">OK</span> : <span className="pill neutral">Not run</span>}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
      <section className="panel">
        <div className="panel-h">
          <h2>Recent runs</h2>
        </div>
        {runs.data.length ? (
          <table className="t">
            <thead>
              <tr>
                <th>Started</th>
                <th>Source</th>
                <th className="num">Seen</th>
                <th className="num">New</th>
                <th className="num">Updated</th>
                <th>Result</th>
              </tr>
            </thead>
            <tbody>
              {runs.data.map((r) => (
                <tr key={r.id}>
                  <td>
                    {fmtDate(r.started_at)} <span style={{ color: "var(--ink-3)" }}>{new Date(r.started_at).toISOString().slice(11, 16)} UTC</span>
                  </td>
                  <td className="mono">{r.source_id}</td>
                  <td className="num">{r.items_seen}</td>
                  <td className="num">{r.items_new}</td>
                  <td className="num">{r.items_updated}</td>
                  <td style={{ fontSize: 13 }}>{r.error ? <span style={{ color: "var(--crit)" }}>{r.error}</span> : r.note ?? r.status}</td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : (
          <div className="empty">No runs yet.</div>
        )}
      </section>
    </>
  );
}
