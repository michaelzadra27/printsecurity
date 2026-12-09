"use client";
// Step 3: the report. Summary (graphics), Actions (what to do, by model), Devices, Advisories, and one Export
// that downloads the workbook and opens the print dialog for the PDF.
import { Fragment, useMemo, useState } from "react";
import { byAdvisory, byModel, countBy, endingSoon, ENDING_MONTHS, fleetOrder, makeOf, makeRank, modelOrder, STATUS, STATUS_ORDER, type DeviceResult, type ModelRollup, type Status } from "@/report/analyze";
import { KIND } from "@/report/kind";
import { exportWorkbook } from "./export";

type Tab = "summary" | "actions" | "devices" | "advisories";

interface Props {
  customer: string;
  results: DeviceResult[];
  excluded: number;
  asOf: string;
  today: string;
  fileName: string;
  onBack: () => void;
}

const pct = (n: number, d: number) => (d ? Math.round((n / d) * 100) : 0);
const fmt = (iso: string | null | undefined) =>
  iso ? new Date(iso.slice(0, 10) + "T00:00:00Z").toLocaleDateString("en-US", { year: "numeric", month: "short", day: "numeric", timeZone: "UTC" }) : "—";
const cvss = (n: number | null) => (n == null ? "—" : n.toFixed(1));

export function ReportView(p: Props) {
  const [tab, setTab] = useState<Tab>("summary");
  const models = useMemo(() => byModel(p.results), [p.results]);
  const advisories = useMemo(() => byAdvisory(p.results), [p.results]);
  const ctx = { ...p, models, advisories };

  function doExport() {
    exportWorkbook(ctx);
    // Let the download start, then the PDF via the browser's print dialog (Save as PDF).
    const title = document.title;
    document.title = `${p.customer} - Fleet security report - ${p.today}`;
    setTimeout(() => {
      window.print();
      document.title = title;
    }, 400);
  }

  return (
    <>
      <div className="rp-screen">
        <div className="rp-bar">
          <nav className="rp-tabs" aria-label="Report sections">
            {(
              [
                ["summary", "Summary"],
                ["actions", "Actions"],
                ["devices", `Devices ${p.results.length}`],
                ["advisories", `Advisories ${advisories.length}`],
              ] as [Tab, string][]
            ).map(([t, l]) => (
              <button key={t} type="button" aria-current={tab === t} onClick={() => setTab(t)}>
                {l}
              </button>
            ))}
          </nav>
          <div className="rp-bar-r">
            <button type="button" className="linkish" onClick={p.onBack}>
              Back to review
            </button>
            <button type="button" className="btn solid" onClick={doExport} title="Downloads the Excel workbook and opens Save as PDF">
              Export · Excel + PDF
            </button>
          </div>
        </div>
        {tab === "summary" && <Summary {...ctx} onOpen={setTab} />}
        {tab === "actions" && <Actions models={models} />}
        {tab === "devices" && <Devices results={p.results} />}
        {tab === "advisories" && <Advisories advisories={advisories} total={p.results.length} />}
      </div>

      {/* What the PDF contains. Hidden on screen. */}
      <div className="print-only">
        <Summary {...ctx} print />
        <div className="pg">
          <Actions models={models} print />
        </div>
        {/* Advisories flow straight on after Actions; no forced page break, so short sections don't leave half-empty pages. */}
        <div className="pg-flow">
          <Advisories advisories={advisories} total={p.results.length} print />
        </div>
        <p className="print-note">
          The full device list ({p.results.length} devices, with firmware, IP, location and per-device action) is in the Excel workbook exported with this
          report.
        </p>
      </div>
    </>
  );
}

// ── Summary ──

type Ctx = Props & { models: ModelRollup[]; advisories: ReturnType<typeof byAdvisory> };

function StatusBar({ counts, total, legend = true }: { counts: Map<string, number>; total: number; legend?: boolean }) {
  return (
    <>
      <div className="sbar" role="img" aria-label={STATUS_ORDER.map((s) => `${STATUS[s].label} ${counts.get(s) ?? 0}`).join(", ")}>
        {STATUS_ORDER.map((s) => (counts.get(s) ? <span key={s} className={`st-${s}`} style={{ flexGrow: counts.get(s) }} title={`${STATUS[s].label}: ${counts.get(s)}`} /> : null))}
      </div>
      {legend && (
        <ul className="slegend">
          {STATUS_ORDER.filter((s) => counts.get(s)).map((s) => (
            <li key={s}>
              <i className={`st-${s}`} />
              <span>{STATUS[s].label}</span>
              <b className="tabular">{counts.get(s)}</b>
              <span className="dim tabular">{pct(counts.get(s)!, total)}%</span>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

function Summary(c: Ctx & { onOpen?: (t: Tab) => void; print?: boolean }) {
  const r = c.results;
  const counts = countBy(r, (d) => d.status);
  const act = (counts.get("eos") ?? 0) + (counts.get("update") ?? 0) + (counts.get("check") ?? 0) + (counts.get("ending") ?? 0);
  const exploited = r.filter((d) => d.exploited).length;
  const critical = r.filter((d) => (d.worstOpenCvss ?? 0) >= 9).length;

  const makes = [...countBy(r, (d) => d.modelMake ?? d.make ?? "Other")].sort((a, b) => b[1] - a[1]);
  const maxMake = makes[0]?.[1] ?? 1;

  const year = Number(c.today.slice(0, 4));
  const eosYears = countBy(
    r.filter((d) => d.endOfSupport),
    (d) => {
      const y = Number(d.endOfSupport!.slice(0, 4));
      return String(y < year - 4 ? year - 4 : y > year + 6 ? year + 6 : y);
    },
  );
  const years = Array.from({ length: 11 }, (_, i) => year - 4 + i);
  const maxYear = Math.max(1, ...eosYears.values());
  const noEos = r.filter((d) => !d.endOfSupport).length;

  const top = c.models.filter((m) => m.devices.some((d) => d.status !== "ok" && d.status !== "unknown")).slice(0, c.print ? 12 : 10);

  return (
    <section className="rp-sum">
      <div className="sum-head">
        <div>
          <div className="eyebrow">Fleet security report</div>
          <h2 className="sum-title">{c.customer}</h2>
          <p className="dim">
            Prepared {fmt(c.today)} · {r.length} devices · {c.models.length} models · security data as of {fmt(c.asOf)}
            {c.excluded > 0 && ` · ${c.excluded} device${c.excluded === 1 ? "" : "s"} left out (no confirmed model)`}
          </p>
        </div>
        <div className="sum-big">
          <span className="n tabular">{act}</span>
          <span className="of">
            of {r.length} devices
            <br />
            need action ({pct(act, r.length)}%)
          </span>
        </div>
      </div>

      <StatusBar counts={counts} total={r.length} />

      <dl className="rp-stats six">
        <div className="crit">
          <dt>Past end of support</dt>
          <dd>{counts.get("eos") ?? 0}</dd>
        </div>
        <div className="high">
          <dt>Firmware update needed</dt>
          <dd>{counts.get("update") ?? 0}</dd>
        </div>
        <div className="med">
          <dt>Verify firmware</dt>
          <dd>{counts.get("check") ?? 0}</dd>
        </div>
        <div>
          <dt>Support ends ≤ {ENDING_MONTHS} mo</dt>
          <dd>{r.filter((d) => endingSoon(d.endOfSupport, c.today)).length}</dd>
        </div>
        <div className={exploited ? "crit" : undefined}>
          <dt>Exploited-in-the-wild exposure</dt>
          <dd>{exploited}</dd>
        </div>
        <div className={critical ? "high" : undefined}>
          <dt>Open critical (CVSS 9+)</dt>
          <dd>{critical}</dd>
        </div>
      </dl>

      <div className="sum-two">
        <div className="panel">
          <div className="panel-h">
            <h2>By manufacturer</h2>
            <span className="meta">Devices · status</span>
          </div>
          <ul className="mk">
            {makes.map(([mk, n]) => {
              const ds = r.filter((d) => (d.modelMake ?? d.make ?? "Other") === mk);
              return (
                <li key={mk}>
                  <span className="mk-n">{mk}</span>
                  <span className="mk-bar" style={{ width: `${Math.max(6, (n / maxMake) * 100)}%` }}>
                    <StatusBar counts={countBy(ds, (d) => d.status)} total={n} legend={false} />
                  </span>
                  <span className="tabular mk-c">{n}</span>
                </li>
              );
            })}
          </ul>
        </div>
        <div className="panel">
          <div className="panel-h">
            <h2>End of support by year</h2>
            <span className="meta">Devices{noEos ? ` · ${noEos} with no date` : ""}</span>
          </div>
          <div className="yrs">
            {years.map((y) => {
              const n = eosYears.get(String(y)) ?? 0;
              return (
                <div key={y} className={`yr${y < year ? " past" : y === year ? " now" : ""}`}>
                  <span className="yr-n tabular">{n || ""}</span>
                  <span className="yr-b" style={{ height: `${(n / maxYear) * 100}%` }} />
                  <span className="yr-l mono">
                    {y === year - 4 ? `≤${String(y).slice(2)}` : y === year + 6 ? `${String(y).slice(2)}+` : `’${String(y).slice(2)}`}
                  </span>
                </div>
              );
            })}
          </div>
        </div>
      </div>

      <div className="panel">
        <div className="panel-h">
          <h2>Models needing action</h2>
          {c.onOpen && (
            <button type="button" className="linkish" onClick={() => c.onOpen!("actions")}>
              All actions →
            </button>
          )}
        </div>
        <ModelTable models={top} />
      </div>

      <div className="prose sum-method">
        <h3>How to read this</h3>
        <p>
          Each device takes its model&apos;s published advisories and end-of-support date. Where the vendor published the fixed firmware (HP today), the
          device&apos;s own firmware is compared with it: older firmware is <b>Firmware update</b>, newer is fixed and drops off. Where no fixed version is
          published, the advisory stays open as <b>Verify firmware</b>. Devices past end of support no longer receive security fixes and are marked{" "}
          <b>End of support</b> whatever their firmware. Grades are the model&apos;s public score (A best, F worst).
        </p>
      </div>
    </section>
  );
}

function ModelTable({ models }: { models: ModelRollup[] }) {
  return (
    <table className="t rp-t">
      <thead>
        <tr>
          <th>Model</th>
          <th className="num">Devices</th>
          <th>Grade</th>
          <th>Status</th>
          <th className="num">Open adv.</th>
          <th className="num">Worst</th>
          <th>End of support</th>
          <th>Action</th>
        </tr>
      </thead>
      <tbody>
        {models.map((m) => {
          const worst = STATUS_ORDER.find((s) => m.statuses.get(s))!;
          return (
            <tr key={m.key}>
              <td>{m.name}</td>
              <td className="num">{m.devices.length}</td>
              <td>
                <span className={`grade ${m.grade ?? "none"}`}>{m.grade ?? "–"}</span>
              </td>
              <td className="minibar">
                <StatusBar counts={m.statuses} total={m.devices.length} legend={false} />
              </td>
              <td className="num">{m.open || <span className="dim">0</span>}</td>
              <td className="num mono">{cvss(m.worstCvss)}</td>
              <td className="mono">{m.endOfSupport ?? <span className="dim">—</span>}</td>
              <td>
                {worst === "update" && m.target ? (
                  <>
                    Update to <span className="mono">{m.target}</span>+
                  </>
                ) : (
                  STATUS[worst].action
                )}
              </td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

// ── Actions ──

function Actions({ models, print }: { models: ModelRollup[]; print?: boolean }) {
  const [open, setOpen] = useState<string | null>(null);
  const order = modelOrder(makeRank(models.flatMap((m) => m.devices)));
  const sections: { s: Status; intro: string }[] = [
    { s: "eos", intro: "No longer receive security fixes. Replace; until then, keep them off untrusted networks and disable unused services." },
    { s: "update", intro: "Running firmware older than the vendor's fix. Update to the listed version or later." },
    { s: "check", intro: "Advisories are published for these models but the vendor didn't publish a fixed version we can compare. Check the firmware against each notice." },
    { s: "ending", intro: `Support ends within ${ENDING_MONTHS} months. Plan the replacement now.` },
  ];
  return (
    <section className="rp-actions">
      {sections.map(({ s, intro }) => {
        const rows = models
          .map((m) => ({ m, ds: m.devices.filter((d) => d.status === s) }))
          .filter((x) => x.ds.length)
          .sort((a, b) => order(a.m, b.m));
        if (!rows.length) return null;
        const n = rows.reduce((t, x) => t + x.ds.length, 0);
        return (
          <div className="panel act" key={s}>
            <div className="panel-h">
              <h2>
                <i className={`dot st-${s}`} /> {STATUS[s].action}
              </h2>
              <span className="meta">
                {n} device{n === 1 ? "" : "s"} · {rows.length} model{rows.length === 1 ? "" : "s"}
              </span>
            </div>
            <p className="act-intro">{intro}</p>
            <table className={`t rp-t${print ? " act-t" : ""}`}>
              <thead>
                <tr>
                  <th>Model</th>
                  <th className="num">Devices</th>
                  <th>{s === "update" ? "Install" : s === "check" ? "Advisories to check" : "End of support"}</th>
                  <th>{print ? "Serials" : ""}</th>
                </tr>
              </thead>
              <tbody>
                {rows.map(({ m, ds }, i) => {
                  const id = `${s}:${m.key}`;
                  const grp = `${m.make}·${m.kind}`;
                  const prev = rows[i - 1];
                  const head = !prev || `${prev.m.make}·${prev.m.kind}` !== grp;
                  const inGrp = head ? rows.filter((x) => `${x.m.make}·${x.m.kind}` === grp).reduce((t, x) => t + x.ds.length, 0) : 0;
                  const adv = [...new Map(ds.flatMap((d) => d.open).map((f) => [f.advisory.id, f.advisory])).values()];
                  return (
                    <Fragment key={id}>
                      {head && <GroupRow make={m.make} kind={KIND[m.kind].plural} n={inGrp} span={4} />}
                      <tr>
                        <td>{m.name}</td>
                        <td className="num">{ds.length}</td>
                        <td>
                          {s === "update" ? (
                            <span className="mono">{ds.map((d) => d.target).filter(Boolean).sort().at(-1)} or later</span>
                          ) : s === "check" ? (
                            <span className="advs">
                              {adv.slice(0, print ? 12 : 6).map((a) => (
                                <a key={a.id} href={a.url ?? undefined} target="_blank" rel="noreferrer" className="mono">
                                  {a.vendorId}
                                </a>
                              ))}
                              {adv.length > (print ? 12 : 6) && <span className="dim">+{adv.length - (print ? 12 : 6)}</span>}
                            </span>
                          ) : (
                            <span className="mono">{fmt(m.endOfSupport)}</span>
                          )}
                        </td>
                        <td className={print ? undefined : "num"}>
                          {print ? (
                            <span className="mono serials">{ds.map((d) => d.serial ?? `row ${d.row}`).join(", ")}</span>
                          ) : (
                            <button type="button" className="linkish" onClick={() => setOpen(open === id ? null : id)}>
                              {open === id ? "Hide devices" : "Devices"}
                            </button>
                          )}
                        </td>
                      </tr>
                      {!print && open === id && (
                        <tr className="sub-row">
                          <td colSpan={4}>
                            <DeviceMini ds={ds} />
                          </td>
                        </tr>
                      )}
                    </Fragment>
                  );
                })}
              </tbody>
            </table>
          </div>
        );
      })}
    </section>
  );
}

function DeviceMini({ ds }: { ds: DeviceResult[] }) {
  return (
    <table className="t compact">
      <thead>
        <tr>
          <th>Serial</th>
          <th>Firmware now</th>
          <th>IP</th>
          <th>Hostname</th>
          <th>Location</th>
        </tr>
      </thead>
      <tbody>
        {ds.map((d) => (
          <tr key={d.row}>
            <td className="mono">{d.serial ?? `row ${d.row}`}</td>
            <td className="mono">{d.firmware ?? "—"}</td>
            <td className="mono">{d.ip ?? ""}</td>
            <td className="mono">{d.hostname ?? ""}</td>
            <td>{d.location ?? ""}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

// ── Devices ──

function Devices({ results, print }: { results: DeviceResult[]; print?: boolean }) {
  const [st, setSt] = useState<Status | "all">("all");
  const [q, setQ] = useState("");
  const counts = countBy(results, (d) => d.status);
  const rows = [...results]
    .filter((d) => print || st === "all" || d.status === st)
    .filter((d) => print || !q || [d.serial, d.modelName, d.ip, d.location, d.hostname, d.firmware].some((v) => v?.toLowerCase().includes(q.toLowerCase())))
    .sort(fleetOrder(results));
  const grp = (d: DeviceResult) => `${makeOf(d)}·${d.kind}`;
  const inGrp = countBy(rows, grp);
  return (
    <section className="rp-devices">
      {print ? (
        <div className="panel-h">
          <h2>All devices</h2>
          <span className="meta">{results.length}</span>
        </div>
      ) : (
        <div className="dev-tools">
          <div className="chips">
            <button type="button" className="chip" aria-current={st === "all"} onClick={() => setSt("all")}>
              All {results.length}
            </button>
            {STATUS_ORDER.filter((s) => counts.get(s)).map((s) => (
              <button key={s} type="button" className="chip" aria-current={st === s} onClick={() => setSt(s)}>
                <i className={`dot st-${s}`} /> {STATUS[s].label} {counts.get(s)}
              </button>
            ))}
          </div>
          <input className="rp-filter" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Filter by serial, model, firmware, IP, location…" />
        </div>
      )}
      <table className="t rp-t compact">
        <thead>
          <tr>
            <th>Status</th>
            <th>Serial</th>
            <th>Model</th>
            <th>Type</th>
            <th>Firmware</th>
            <th>IP</th>
            <th>Location</th>
            <th>End of support</th>
            <th className="num">Open</th>
            <th className="num">Worst</th>
            <th>Action</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((d, i) => (
            <Fragment key={d.row}>
              {(i === 0 || grp(rows[i - 1]) !== grp(d)) && <GroupRow make={makeOf(d)} kind={KIND[d.kind].plural} n={inGrp.get(grp(d)) ?? 0} span={11} />}
            <tr>
              <td className="nowrap">
                <i className={`dot st-${d.status}`} /> {STATUS[d.status].label}
                {d.exploited && <span className="pill kev">Exploited</span>}
              </td>
              <td className="mono">{d.serial ?? `row ${d.row}`}</td>
              <td>{d.modelName}</td>
              <td className="dim">{KIND[d.kind].label}</td>
              <td className="mono">{d.firmware ?? "—"}</td>
              <td className="mono">{d.ip ?? ""}</td>
              <td>{d.location ?? ""}</td>
              <td className="mono">{d.endOfSupport ?? "—"}</td>
              <td className="num">{d.open.length || ""}</td>
              <td className="num mono">{d.worstOpenCvss != null ? d.worstOpenCvss.toFixed(1) : ""}</td>
              <td>{d.action}</td>
            </tr>
            </Fragment>
          ))}
        </tbody>
      </table>
      {!rows.length && <p className="empty">No devices match.</p>}
    </section>
  );
}

/** Sub-heading row inside a table: "HP · Printers · 12 devices". */
function GroupRow({ make, kind, n, span }: { make: string | null; kind: string; n: number; span: number }) {
  return (
    <tr className="grp-row">
      <td colSpan={span}>
        <b>{make ?? "Other"}</b> · {kind} <span className="dim">· {n} device{n === 1 ? "" : "s"}</span>
      </td>
    </tr>
  );
}

// ── Advisories ──

function Advisories({ advisories, total, print }: { advisories: ReturnType<typeof byAdvisory>; total: number; print?: boolean }) {
  return (
    <section className="rp-adv">
      <div className="panel-h">
        <h2>Open advisories across the fleet</h2>
        <span className="meta">Exploited first, then by CVSS</span>
      </div>
      <table className="t rp-t">
        <thead>
          <tr>
            <th>Advisory</th>
            <th className="num">CVSS</th>
            <th className="num">Need update</th>
            <th className="num">To verify</th>
            <th>Models</th>
            <th>Fixed in</th>
          </tr>
        </thead>
        <tbody>
          {advisories.map((a) => (
            <tr key={a.advisory.id}>
              <td>
                <div>
                  <span className="vendor">{a.advisory.vendor}</span> <span className="mono">{a.advisory.vendorId}</span>
                  {a.advisory.kev && <span className="pill kev">Exploited</span>}
                </div>
                <div className={print ? "dim" : undefined}>
                  {a.advisory.url ? (
                    <a href={a.advisory.url} target="_blank" rel="noreferrer">
                      {a.advisory.title}
                    </a>
                  ) : (
                    a.advisory.title
                  )}
                </div>
              </td>
              <td className="num mono">{cvss(a.advisory.cvss)}</td>
              <td className="num">{a.vulnerable.length || <span className="dim">0</span>}</td>
              <td className="num">{a.unknown.length || <span className="dim">0</span>}</td>
              <td className="small">{[...a.models].slice(0, 4).join(", ") + (a.models.size > 4 ? ` +${a.models.size - 4}` : "")}</td>
              <td className="mono small">{a.advisory.fixes.length ? `${a.advisory.fixes.length} firmware branch${a.advisory.fixes.length === 1 ? "" : "es"}` : "—"}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {!advisories.length && <p className="empty">No open advisories on the {total} devices.</p>}
    </section>
  );
}
