"use client";
import { usePathname } from "next/navigation";
import { Nav } from "./ui";

export function NavClient() {
  const path = usePathname();
  const current = path === "/" ? "/" : "/" + (path.split("/")[1] ?? "");
  return <Nav current={current} />;
}
