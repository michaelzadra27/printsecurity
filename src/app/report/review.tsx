"use client";
// Step 2: check what was read and how each model name matched, fix or drop what's wrong, then build.
import { useEffect, useState } from "react";
import { daysBetween, OFFLINE_DAYS, type Device, type ParsedSheet } from "@/report/columns";
import type { ModelInfo } from "@/report/types";

export interface Group {
  id: string;
  make: string | null;
  model: string;
  count: number;
  key: string | null;
  /** auto = sure match · picked = confirmed by the reviewer · pending = best guess · none = no match */
  status: "auto" | "picked" | "pending" | "none";
  confidence: number | null;
}

interface Props {
  fileName: string;
  sheet: ParsedSheet;
  customer: string;
  setCustomer: (s: string) => void;
  devices: Device[];
  groups: Group[];
  models: Record<string, ModelInfo>;
  onRemoveGroup: (id: string) => void;
  onRemoveDevices: (rows: number[]) => void;
  onAccept: (id: string) => void;
  onPick: (id: string, key: string) => Promise<void>;
  onContinue: () => void;
}

export function Review(p: Props) {
  const attention = p.groups.filter((g) => g.status === "pending" || g.status === "none");
  const matched = p.groups.filter((g) => g.status === "auto" || g.status === "picked");
  const noModel = p.devices.filter((d) => !d.model);
  const noFw = p.devices.filter((d) => d.model && !d.firmware).length;
  const ready = matched.reduce((n, g) => n + g.count, 0);
  const left = p.devices.length - ready;
  const offline = p.devices.filter((d) => d.offline);
  const [showDevices, setShowDevices] = useState(false);
  const [onlyOffline, setOnlyOffline] = useState(false);
  const [filter, setFilter] = useState("");

  const cols = Object.entries(p.sheet.columns)
    .map(([, h]) => h)
    .join(" · ");

  return (
    <section className="rp-review">
      <dl className="rp-stats">
        <div>
          <dt>Devices</dt>
          <dd>{p.devices.length}</dd>
        </div>
        <div>
          <dt>Models</dt>
          <dd>{p.groups.length}</dd>
        </div>
        <div>
          <dt>Matched</dt>
          <dd>{matched.length}</dd>
        </div>
        <div className={attention.length ? "warn" : undefined}>
          <dt>Need a look</dt>
          <dd>{attention.length}</dd>
        </div>
        <div className={noModel.length ? "warn" : undefined}>
          <dt>No model name</dt>
          <dd>{noModel.length}</dd>
        </div>
        <div>
          <dt>No firmware</dt>
          <dd>{noFw}</dd>
        </div>
        <div className={offline.length ? "warn" : undefined}>
          <dt>Likely offline</dt>
          <dd>{offline.length}</dd>
        </div>
      </dl>

      <p className="rp-meta">
        <span className="mono">{p.fileName}</span> · sheet “{p.sheet.sheet}”, header row {p.sheet.headerRow}
        {p.sheet.duplicates > 0 && ` · ${p.sheet.duplicates} duplicate serial${p.sheet.duplicates === 1 ? "" : "s"} skipped`} · columns used: {cols}
      </p>

      <label className="rp-field">
        <span className="label">Customer</span>
        <input value={p.customer} onChange={(e) => p.setCustomer(e.target.value)} placeholder="Customer name (shown on the report)" />
      </label>

      {(attention.length > 0 || noModel.length > 0) && (
        <div className="panel">
          <div className="panel-h">
            <h2>Needs a look</h2>
            <span className="meta">Pick the model, accept the suggestion, or remove</span>
          </div>
          <table className="t rp-t">
            <thead>
              <tr>
                <th>In the file</th>
                <th className="num">Devices</th>
                <th>Suggested model</th>
                <th>Choose model</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {attention.map((g) => (
                <tr key={g.id}>
                  <td>
                    <span className="vendor">{g.make ?? "—"}</span> {g.model}
                  </td>
                  <td className="num">{g.count}</td>
                  <td>
                    {g.key && p.models[g.key] ? (
                      <>
                        {p.models[g.key].name} <span className="mono dim">{g.confidence != null ? `${Math.round(g.confidence * 100)}%` : ""}</span>{" "}
                        <button type="button" className="linkish" onClick={() => p.onAccept(g.id)}>
                          Use this
                        </button>
                      </>
                    ) : (
                      <span className="dim">No match</span>
                    )}
                  </td>
                  <td>
                    <ModelPicker onPick={(k) => p.onPick(g.id, k)} initial={g.model} />
                  </td>
                  <td className="num">
                    <button type="button" className="linkish" onClick={() => p.onRemoveGroup(g.id)}>
                      Remove
                    </button>
                  </td>
                </tr>
              ))}
              {noModel.map((d) => (
                <tr key={`row-${d.row}`}>
                  <td>
                    <span className="vendor">{d.make ?? "—"}</span> <span className="dim">no model name · row {d.row}</span>
                  </td>
                  <td className="num">1</td>
                  <td className="dim mono">{d.serial ?? ""}</td>
                  <td className="dim">Left out of the report</td>
                  <td className="num">
                    <button type="button" className="linkish" onClick={() => p.onRemoveDevices([d.row])}>
                      Remove
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <div className="panel">
        <div className="panel-h">
          <h2>Matched models</h2>
          <span className="meta">{ready} devices</span>
        </div>
        <table className="t rp-t">
          <thead>
            <tr>
              <th>In the file</th>
              <th>Matched to</th>
              <th className="num">Devices</th>
              <th>Grade</th>
              <th>Advisories</th>
              <th>End of support</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {[...matched]
              .sort((a, b) => b.count - a.count)
              .map((g) => {
                const m = g.key ? p.models[g.key] : undefined;
                return (
                  <tr key={g.id}>
                    <td>
                      <span className="vendor">{g.make ?? "—"}</span> {g.model}
                    </td>
                    <td>
                      {m ? (
                        <a href={`/models/${m.key}`} target="_blank" rel="noreferrer">
                          {m.name}
                        </a>
                      ) : (
                        "—"
                      )}
                      {g.status === "picked" && <span className="mono dim"> · picked</span>}
                    </td>
                    <td className="num">{g.count}</td>
                    <td>
                      <span className={`grade ${m?.grade ?? "none"}`}>{m?.grade ?? "–"}</span>
                    </td>
                    <td className="num">{m?.advisories.length || <span className="dim">0</span>}</td>
                    <td className="mono">{m?.endOfSupport ?? <span className="dim">—</span>}</td>
                    <td className="num nowrap">
                      <ModelPicker compact onPick={(k) => p.onPick(g.id, k)} initial={g.model} />{" "}
                      <button type="button" className="linkish" onClick={() => p.onRemoveGroup(g.id)}>
                        Remove
                      </button>
                    </td>
                  </tr>
                );
              })}
          </tbody>
        </table>
      </div>

      {offline.length > 0 && (
        <div className="panel">
          <div className="panel-h">
            <h2>Likely offline</h2>
            <span className="meta">
              No reading in {OFFLINE_DAYS}+ days before {p.sheet.asOf}
            </span>
          </div>
          <p className="act-intro">
            {offline.length} device{offline.length === 1 ? " hasn't" : "s haven't"} reported in over {OFFLINE_DAYS} days. They may be unplugged, moved to another
            network, or gone. They stay in the report marked <b>Likely offline</b> unless you remove them.
          </p>
          <div className="rp-off-actions">
            <button
              type="button"
              className="linkish"
              onClick={() => {
                setShowDevices(true);
                setOnlyOffline(true);
              }}
            >
              Show them
            </button>
            <button type="button" className="linkish" onClick={() => confirm(`Remove ${offline.length} likely offline devices from the report?`) && p.onRemoveDevices(offline.map((d) => d.row))}>
              Remove all {offline.length}
            </button>
          </div>
        </div>
      )}

      <div className="panel">
        <div className="panel-h">
          <h2>Devices</h2>
          <button type="button" className="linkish" onClick={() => setShowDevices((s) => !s)}>
            {showDevices ? "Hide" : `Show all ${p.devices.length} to remove individual devices`}
          </button>
        </div>
        {showDevices && (
          <>
            <div className="dev-tools">
              <input className="rp-filter" value={filter} onChange={(e) => setFilter(e.target.value)} placeholder="Filter by serial, model, IP, location…" />
              {offline.length > 0 && (
                <label className="rp-check">
                  <input type="checkbox" checked={onlyOffline} onChange={(e) => setOnlyOffline(e.target.checked)} /> Only likely offline ({offline.length})
                </label>
              )}
            </div>
            <table className="t rp-t compact">
              <thead>
                <tr>
                  <th>Row</th>
                  <th>Serial</th>
                  <th>Make / model</th>
                  <th>Firmware</th>
                  <th>IP</th>
                  <th>Location</th>
                  <th>Last seen</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {p.devices
                  .filter((d) => !onlyOffline || d.offline)
                  .filter((d) => !filter || [d.serial, d.model, d.make, d.ip, d.location, d.hostname].some((v) => v?.toLowerCase().includes(filter.toLowerCase())))
                  .map((d) => (
                    <tr key={d.row}>
                      <td className="mono dim">{d.row}</td>
                      <td className="mono">{d.serial ?? "—"}</td>
                      <td>
                        <span className="vendor">{d.make}</span> {d.model ?? <span className="dim">—</span>}
                      </td>
                      <td className="mono">{d.firmware ?? <span className="dim">—</span>}</td>
                      <td className="mono">{d.ip ?? ""}</td>
                      <td>{d.location ?? ""}</td>
                      <td className="mono nowrap">
                        {d.lastSeen ?? <span className="dim">—</span>}
                        {d.offline && (
                          <span className="pill off" title={`${daysBetween(d.lastSeen!, p.sheet.asOf!)} days without a reading`}>
                            Likely offline
                          </span>
                        )}
                      </td>
                      <td className="num">
                        <button type="button" className="linkish" onClick={() => p.onRemoveDevices([d.row])}>
                          Remove
                        </button>
                      </td>
                    </tr>
                  ))}
              </tbody>
            </table>
          </>
        )}
      </div>

      <div className="rp-go">
        <button type="button" className="btn solid" disabled={!ready} onClick={p.onContinue}>
          Build report · {ready} devices
        </button>
        {left > 0 && (
          <span className="dim">
            {left} device{left === 1 ? "" : "s"} without a confirmed model will be left out.
          </span>
        )}
      </div>
    </section>
  );
}

function ModelPicker({ onPick, initial, compact }: { onPick: (key: string) => Promise<void>; initial: string; compact?: boolean }) {
  const [open, setOpen] = useState(!compact);
  const [q, setQ] = useState(compact ? initial : "");
  const [res, setRes] = useState<{ key: string; name: string; make: string | null }[]>([]);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!open || q.trim().length < 2) {
      setRes([]);
      return;
    }
    const t = setTimeout(async () => {
      const r = await fetch(`/api/report/search?q=${encodeURIComponent(q.trim())}`);
      setRes(r.ok ? await r.json() : []);
    }, 220);
    return () => clearTimeout(t);
  }, [q, open]);

  if (!open)
    return (
      <button type="button" className="linkish" onClick={() => setOpen(true)}>
        Change
      </button>
    );
  return (
    <span className="picker">
      <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search models…" autoFocus={compact} />
      {res.length > 0 && (
        <ul>
          {res.map((m) => (
            <li key={m.key}>
              <button
                type="button"
                disabled={busy}
                onClick={async () => {
                  setBusy(true);
                  await onPick(m.key);
                  setBusy(false);
                  setRes([]);
                  if (compact) setOpen(false);
                }}
              >
                {m.name} <span className="mono dim">{m.key}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
      {compact && (
        <button type="button" className="linkish" onClick={() => setOpen(false)}>
          Cancel
        </button>
      )}
    </span>
  );
}
