"use client";
import { useEffect, useState } from "react";

/** A number that counts up from zero once, on first paint. Plain text when motion is reduced. */
export function CountUp({ value: v, ms = 1100 }: { value: number | null; ms?: number }) {
  const value = v ?? 0;
  const [n, setN] = useState(value);
  useEffect(() => {
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    let raf = 0;
    const t0 = performance.now();
    const tick = (t: number) => {
      const p = Math.min(1, (t - t0) / ms);
      setN(Math.round(value * (1 - Math.pow(1 - p, 4))));
      if (p < 1) raf = requestAnimationFrame(tick);
    };
    setN(0);
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [value, ms]);
  if (v == null) return <span>—</span>;
  return <span className="tabular">{n.toLocaleString("en-US")}</span>;
}
