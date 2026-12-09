// Model names in, security facts per model out. Only make + model text ever reach this route: serials,
// IPs, locations and firmware stay in the browser. Nothing here is logged or stored.
import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { decide } from "@/fetchers/mapping";
import { displayName, modelScore, modelsByKeys, securityFor, type FeedItem } from "@/lib/data";
import { publicDb } from "@/lib/supabase";
import { teamUser } from "@/lib/auth";
import type { Fix, LookupMatch, LookupResponse, ModelAdvisory, ModelInfo } from "@/report/types";

export const dynamic = "force-dynamic";

const Body = z.object({
  items: z.array(z.object({ make: z.string().max(80).nullable(), model: z.string().min(1).max(200) })).max(3000).default([]),
  /** Models picked by hand in review. */
  keys: z.array(z.string().max(40)).max(500).default([]),
});

const chunks = <T,>(xs: T[], n: number) => Array.from({ length: Math.ceil(xs.length / n) }, (_, i) => xs.slice(i * n, i * n + n));

export async function POST(req: NextRequest) {
  if (!(await teamUser())) return NextResponse.json({ error: "Sign in required" }, { status: 401 });
  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Bad request" }, { status: 400 });
  const { items, keys: picked } = parsed.data;
  const db = publicDb();

  // 1) Names → ModelMaster keys, same matcher and bar as the advisory mapping.
  const matches: LookupMatch[] = [];
  for (const part of chunks(items, 300)) {
    const { data, error } = await db.rpc("lookup_models", { p_names: part.map((i) => i.model), p_mfrs: part.map((i) => i.make) });
    if (error) return NextResponse.json({ error: error.message }, { status: 502 });
    const out: LookupMatch[] = part.map(() => ({ key: null, confidence: null, method: null, status: "pending" }));
    for (const l of data as { idx: number; canonical_key: string | null; confidence: number | null; method: string | null; runner_up: number | null }[]) {
      out[l.idx - 1] = { key: l.canonical_key, confidence: l.confidence, method: l.method, status: decide(l) };
    }
    matches.push(...out);
  }

  // 2) Everything we know about those models.
  const keys = [...new Set([...matches.map((m) => m.key), ...picked].filter((k): k is string => !!k))];
  const [catalog, security] = await Promise.all([modelsByKeys(keys), securityFor(keys)]);

  type PM = { id: string; advisory_id: string; live_key: string; fixed_version: string | null };
  const links: PM[] = [];
  for (const part of chunks(keys, 150)) {
    const { data } = await db.from("sec_product_models").select("id, advisory_id, live_key, fixed_version").in("live_key", part);
    links.push(...((data ?? []) as PM[]));
  }
  // Fix release dates (column from migration 0004; the report still works without it).
  const fixDate = new Map<string, string>();
  for (const part of chunks(links.filter((l) => l.fixed_version).map((l) => l.id), 300)) {
    const { data, error } = await db.from("sec_advisory_products").select("id, fixed_date").in("id", part);
    if (error) break;
    for (const r of (data ?? []) as { id: string; fixed_date: string | null }[]) if (r.fixed_date) fixDate.set(r.id, r.fixed_date);
  }
  const feed = new Map<string, FeedItem>();
  for (const part of chunks([...new Set(links.map((l) => l.advisory_id))], 200)) {
    const { data } = await db.from("sec_feed").select("*").in("id", part);
    for (const f of (data ?? []) as FeedItem[]) feed.set(f.id, f);
  }

  const models: Record<string, ModelInfo> = {};
  for (const m of catalog) {
    const per = new Map<string, ModelAdvisory>();
    for (const l of links.filter((x) => x.live_key === m.canonical_key)) {
      const f = feed.get(l.advisory_id);
      if (!f) continue;
      const a =
        per.get(f.id) ??
        per
          .set(f.id, { id: f.id, vendor: f.vendor, vendorId: f.vendor_id, title: f.title, url: f.url, published: f.published_at, cvss: f.cvss, severity: f.severity, kev: f.kev, epss: f.max_epss, fixes: [] })
          .get(f.id)!;
      // "A or B" = several firmware branches; one entry each.
      for (const v of (l.fixed_version ?? "").split(" or ").map((s) => s.trim()).filter(Boolean)) {
        if (!a.fixes.some((x: Fix) => x.version.toUpperCase() === v.toUpperCase())) a.fixes.push({ version: v, date: fixDate.get(l.id) ?? null });
      }
    }
    const advisories = [...per.values()].sort((a, b) => (b.cvss ?? 0) - (a.cvss ?? 0));
    const sec = security.get(m.canonical_key);
    const sc = modelScore(m, sec, advisories.map((a) => ({ cvss: a.cvss, severity: a.severity, kev: a.kev, max_epss: a.epss })));
    models[m.canonical_key] = {
      key: m.canonical_key,
      name: displayName(m),
      make: m.manufacturer,
      grade: sc.rated ? sc.grade : null,
      score: sc.rated ? sc.score : null,
      endOfSupport: sec?.end_of_support ?? m.estimated_end_of_support ?? null,
      eosSource: sc.lifecycleSource,
      category: m.category,
      deviceType: m.device_class ?? m.device_type,
      advisories,
    };
  }

  const body: LookupResponse = { matches, models, asOf: new Date().toISOString() };
  return NextResponse.json(body, { headers: { "Cache-Control": "no-store" } });
}
