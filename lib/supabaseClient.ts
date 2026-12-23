import { createClient } from "@supabase/supabase-js";

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

if (!supabaseUrl || !supabaseAnonKey) {
  throw new Error("Missing Supabase environment variables.");
}

// Keep the SDK's existing storage key so returning members keep their
// session. Server handlers still verify the bearer and league membership.
export const supabase = createClient(supabaseUrl, supabaseAnonKey, {
  auth: {
    autoRefreshToken: typeof window !== "undefined",
    persistSession: typeof window !== "undefined",
    ...(process.env.NEXT_PUBLIC_GENESIS_PREVIEW === "true"
      ? { flowType: "pkce" as const, detectSessionInUrl: false }
      : {}),
  },
});

// An interrupted refresh on mobile resume is not evidence of sign-out.
// The SDK handles rotation. Never retry a write or store a second token copy.
export async function browserSession() {
  const result = await supabase.auth.getSession();
  if (!result.error) return result.data.session;
  if (result.error.name !== "AuthRetryableFetchError") return null;
  await new Promise((resolve) => setTimeout(resolve, 800));
  const retry = await supabase.auth.getSession();
  if (retry.error?.name === "AuthRetryableFetchError") throw retry.error;
  return retry.data.session;
}
