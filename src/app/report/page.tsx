import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { teamUser } from "@/lib/auth";
import { ReportApp } from "./report-app";

export const metadata: Metadata = { title: "Customer report", robots: { index: false } };
export const dynamic = "force-dynamic";

export default async function ReportPage() {
  const user = await teamUser();
  if (!user) redirect("/login?next=/report");
  return <ReportApp user={user} />;
}
