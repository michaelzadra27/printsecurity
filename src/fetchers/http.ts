// Polite HTTP for the fetchers: one identifiable user agent, timeouts, small retries.
const UA = "Mozilla/5.0 (compatible; PrintSecurity/0.1; security advisory aggregator)";

export async function get(url: string, init: RequestInit & { timeoutMs?: number; retries?: number } = {}): Promise<Response> {
  const { timeoutMs = 30_000, retries = 2, headers, ...rest } = init;
  let lastErr: unknown;
  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      const res = await fetch(url, {
        ...rest,
        headers: { "User-Agent": UA, Accept: "*/*", ...headers },
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (res.status === 429 || res.status >= 500) throw new Error(`${res.status} from ${url}`);
      if (!res.ok) throw Object.assign(new Error(`${res.status} from ${url}`), { fatal: true });
      return res;
    } catch (e) {
      lastErr = e;
      if ((e as { fatal?: boolean }).fatal) break;
      await sleep(1500 * (attempt + 1));
    }
  }
  throw lastErr;
}

export const getText = async (url: string, init?: Parameters<typeof get>[1]) => (await get(url, init)).text();
export const getJson = async <T = unknown>(url: string, init?: Parameters<typeof get>[1]) => (await get(url, init)).json() as Promise<T>;
export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Run `fn` over items with at most `n` in flight. */
export async function pool<T, R>(items: T[], n: number, fn: (item: T) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(n, items.length) }, async () => {
      while (next < items.length) {
        const i = next++;
        out[i] = await fn(items[i]);
      }
    }),
  );
  return out;
}
