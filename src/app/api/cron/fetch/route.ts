import { runAll } from "@/fetchers/run";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;

// Vercel Cron calls this daily (vercel.json) with `Authorization: Bearer $CRON_SECRET`.
export async function GET(req: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret || req.headers.get("authorization") !== `Bearer ${secret}`) {
    return new Response("Unauthorized", { status: 401 });
  }
  const results = await runAll();
  const failed = results.filter((r) => r.status === "error").length;
  return Response.json({ ok: failed === 0, results }, { status: failed === results.length ? 500 : 200 });
}
