"use client";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useRef, useState, useTransition } from "react";

/**
 * Search that filters as you type: the URL (?q=) updates after a short pause and the server
 * re-renders the results, so links and the back button still work. Still a plain form without JS.
 */
export function SearchBox({ initial, children }: { initial: string; children: React.ReactNode }) {
  const router = useRouter();
  const path = usePathname();
  const [q, setQ] = useState(initial);
  const [pending, start] = useTransition();
  const first = useRef(true);

  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    const t = setTimeout(() => {
      const term = q.trim();
      start(() => router.replace(term ? `${path}?q=${encodeURIComponent(term)}` : path, { scroll: false }));
    }, 220);
    return () => clearTimeout(t);
  }, [q, path, router]);

  return (
    <>
      <form className="search" action={path} onSubmit={(e) => e.preventDefault()}>
        <input
          name="q"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="Model name or number, e.g. imageRUNNER C5535, bizhub 458e, M607"
          aria-label="Search models"
          autoComplete="off"
          spellCheck={false}
          autoFocus
        />
        <span className={`search-state${pending ? " on" : ""}`} aria-hidden>
          {q ? (
            <button type="button" className="clear" onClick={() => setQ("")}>
              Clear
            </button>
          ) : (
            "Type to search"
          )}
        </span>
      </form>
      <div className={`results${pending ? " pending" : ""}`} aria-busy={pending}>
        {children}
      </div>
    </>
  );
}
