// Model picker for the review step.
import { NextResponse, type NextRequest } from "next/server";
import { displayName, searchModels } from "@/lib/data";
import { teamUser } from "@/lib/auth";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  if (!(await teamUser())) return NextResponse.json({ error: "Sign in required" }, { status: 401 });
  const q = (req.nextUrl.searchParams.get("q") ?? "").slice(0, 120);
  const r = await searchModels(q, 12);
  return NextResponse.json(r.data.map((m) => ({ key: m.canonical_key, name: displayName(m), make: m.manufacturer })), { headers: { "Cache-Control": "no-store" } });
}
