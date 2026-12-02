import { createClient, type SupabaseClient } from "@supabase/supabase-js";

function env(name: string): string {
  const v = process.env[name];
  if (!v) throw new Error(`Missing ${name}. Copy .env.example to .env.local and fill it in.`);
  return v;
}

let publicClient: SupabaseClient | undefined;

/** Anon (publishable) key: what the public site reads with. RLS hides pending mappings. */
export function publicDb(): SupabaseClient {
  publicClient ??= createClient(env("SUPABASE_URL"), env("SUPABASE_ANON_KEY"), {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  return publicClient;
}

/** Secret key: fetchers and the knowledge loader only. Never import this from a client component. */
export function adminDb(): SupabaseClient {
  return createClient(env("SUPABASE_URL"), env("SUPABASE_SECRET_KEY"), {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}
