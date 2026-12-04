"use client";
// The customer report, start to finish, in the browser. The uploaded file and every device row live only in
// this component's memory: close the tab and they're gone. The server only sees make + model names.
import { useEffect, useMemo, useState } from "react";
import type { Device, ParsedSheet } from "@/report/columns";
import { analyzeDevice, type DeviceResult } from "@/report/analyze";
import type { LookupResponse, ModelInfo } from "@/report/types";
import { readFleetFile } from "./upload";
import { Review, type Group } from "./review";
import { ReportView } from "./report-view";

type Stage = { s: "upload" } | { s: "reading" } | { s: "review" } | { s: "report" };

const groupKey = (d: Pick<Device, "make" | "model">) => `${(d.make ?? "").toLowerCase()}|${(d.model ?? "").toLowerCase()}`;

async function lookup(body: unknown): Promise<LookupResponse> {
  const r = await fetch("/api/report/lookup", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  if (r.status === 401) throw new Error("Your sign-in expired. Reload the page to sign in again.");
  if (!r.ok) throw new Error((await r.json().catch(() => null))?.error ?? `Lookup failed (${r.status})`);
  return r.json();
}

export function ReportApp({ user }: { user: string }) {
  const [stage, setStage] = useState<Stage>({ s: "upload" });
  const [customer, setCustomer] = useState("");
  const [file, setFile] = useState<{ name: string; sheet: ParsedSheet } | null>(null);
  const [devices, setDevices] = useState<Device[]>([]);
  const [groups, setGroups] = useState<Group[]>([]);
  const [models, setModels] = useState<Record<string, ModelInfo>>({});
  const [asOf, setAsOf] = useState("");
  const [error, setError] = useState<string | null>(null);

  // Customer data is in memory only: warn before it's thrown away.
  useEffect(() => {
    if (!devices.length) return;
    const h = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", h);
    return () => window.removeEventListener("beforeunload", h);
  }, [devices.length]);

  async function onFile(f: File) {
    setError(null);
    setStage({ s: "reading" });
    try {
      const sheet = await readFleetFile(f);
      const byGroup = new Map<string, Device[]>();
      for (const d of sheet.devices) if (d.model) byGroup.set(groupKey(d), [...(byGroup.get(groupKey(d)) ?? []), d]);
      const firsts = [...byGroup.values()].map((ds) => ds[0]);
      const res = await lookup({ items: firsts.map((d) => ({ make: d.make, model: d.model! })) });
      setGroups(
        firsts.map((d, i) => ({
          id: groupKey(d),
          make: d.make,
          model: d.model!,
          count: byGroup.get(groupKey(d))!.length,
          key: res.matches[i].key,
          status: res.matches[i].key ? res.matches[i].status : "none",
          confidence: res.matches[i].confidence,
        })),
      );
      setModels(res.models);
      setAsOf(res.asOf);
      setDevices(sheet.devices);
      setFile({ name: f.name, sheet });
      if (!customer) setCustomer(f.name.replace(/\.(xlsx|xls|csv)$/i, "").replace(/[_-]+/g, " ").replace(/\busage report\b|\(\d+\)/gi, "").trim());
      setStage({ s: "review" });
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      setStage({ s: "upload" });
    }
  }

  async function pickModel(groupId: string, key: string) {
    if (!models[key]) {
      const res = await lookup({ keys: [key] });
      setModels((m) => ({ ...m, ...res.models }));
    }
    setGroups((gs) => gs.map((g) => (g.id === groupId ? { ...g, key, status: "picked" } : g)));
  }

  function reset() {
    if (devices.length && !confirm("Start over? The current upload and report will be cleared.")) return;
    setDevices([]);
    setGroups([]);
    setModels({});
    setFile(null);
    setCustomer("");
    setStage({ s: "upload" });
  }

  const today = new Date().toISOString().slice(0, 10);
  const results: DeviceResult[] = useMemo(() => {
    if (stage.s !== "report") return [];
    const g = new Map(groups.map((x) => [x.id, x]));
    return devices.flatMap((d) => {
      const grp = d.model ? g.get(groupKey(d)) : undefined;
      const key = grp && grp.status !== "none" && grp.status !== "pending" ? grp.key : null;
      return key && models[key] ? [analyzeDevice(d, key, models[key], today)] : [];
    });
  }, [stage.s, devices, groups, models, today]);

  const excluded = stage.s === "report" ? devices.length - results.length : 0;

  return (
    <div className="rp">
      <header className="rp-head">
        <div>
          <div className="eyebrow">Customer assessment</div>
          <h1>Fleet security report</h1>
        </div>
        <div className="rp-who">
          <span>{user}</span>
          {stage.s !== "upload" && stage.s !== "reading" && (
            <button type="button" className="linkish" onClick={reset}>
              Start over
            </button>
          )}
          <form action="/auth/signout" method="post">
            <button className="linkish" type="submit">
              Sign out
            </button>
          </form>
        </div>
      </header>

      <ol className="rp-steps" aria-label="Steps">
        {(["Upload", "Review", "Report"] as const).map((l, i) => {
          const at = stage.s === "report" ? 2 : stage.s === "review" ? 1 : 0;
          return (
            <li key={l} aria-current={at === i ? "step" : undefined} className={i < at ? "done" : undefined}>
              <span className="mono">0{i + 1}</span> {l}
            </li>
          );
        })}
      </ol>

      {(stage.s === "upload" || stage.s === "reading") && (
        <Upload customer={customer} setCustomer={setCustomer} onFile={onFile} busy={stage.s === "reading"} error={error} />
      )}

      {stage.s === "review" && file && (
        <Review
          fileName={file.name}
          sheet={file.sheet}
          customer={customer}
          setCustomer={setCustomer}
          devices={devices}
          groups={groups}
          models={models}
          onRemoveGroup={(id) => {
            setDevices((ds) => ds.filter((d) => groupKey(d) !== id));
            setGroups((gs) => gs.filter((g) => g.id !== id));
          }}
          onRemoveDevices={(rows) => {
            const drop = new Set(rows);
            const next = devices.filter((d) => !drop.has(d.row));
            setDevices(next);
            setGroups((gs) =>
              gs.flatMap((g) => {
                const n = next.filter((d) => d.model && groupKey(d) === g.id).length;
                return n ? [{ ...g, count: n }] : [];
              }),
            );
          }}
          onAccept={(id) => setGroups((gs) => gs.map((g) => (g.id === id ? { ...g, status: "picked" } : g)))}
          onPick={pickModel}
          onContinue={() => setStage({ s: "report" })}
        />
      )}

      {stage.s === "report" && (
        <ReportView customer={customer || "Customer"} results={results} excluded={excluded} asOf={asOf} today={today} fileName={file?.name ?? ""} onBack={() => setStage({ s: "review" })} />
      )}
    </div>
  );
}

function Upload({ customer, setCustomer, onFile, busy, error }: { customer: string; setCustomer: (s: string) => void; onFile: (f: File) => void; busy: boolean; error: string | null }) {
  const [over, setOver] = useState(false);
  return (
    <section className="rp-upload">
      <label className="rp-field">
        <span className="label">Customer</span>
        <input value={customer} onChange={(e) => setCustomer(e.target.value)} placeholder="Customer name (shown on the report)" />
      </label>
      <label
        className={`drop${over ? " over" : ""}${busy ? " busy" : ""}`}
        onDragOver={(e) => {
          e.preventDefault();
          setOver(true);
        }}
        onDragLeave={() => setOver(false)}
        onDrop={(e) => {
          e.preventDefault();
          setOver(false);
          const f = e.dataTransfer.files[0];
          if (f && !busy) onFile(f);
        }}
      >
        <input
          type="file"
          accept=".xlsx,.xls,.csv"
          disabled={busy}
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) onFile(f);
            e.target.value = "";
          }}
        />
        <span className="drop-t">{busy ? "Reading the file and matching models…" : "Drop a fleet file here, or click to choose"}</span>
        <span className="drop-m">UDCA usage report, HP device list, or any export with Manufacturer, Model, Serial and Firmware columns · .xlsx .xls .csv</span>
      </label>
      {error && <p className="note warn">{error}</p>}
      <div className="rp-privacy">
        <span className="label">Privacy</span>
        <p>
          The file is read in this browser tab. Only make and model names are sent to look up security data; serial numbers, IP addresses, locations and
          firmware never leave this page, and nothing is saved. Close the tab and the data is gone.
        </p>
      </div>
    </section>
  );
}
