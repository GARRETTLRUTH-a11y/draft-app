import { createClient } from "@supabase/supabase-js";

// Resolve the private home room only for members who can already read it.
export async function GET(request: Request) {
  const id = process.env.GENESIS_ROOM_ID?.trim();
  const auth = request.headers.get("authorization");
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anon = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  const headers = { "Cache-Control": "private, no-store" };
  const denied = () => new Response(null, { status: 404, headers });
  if (
    !id ||
    !url ||
    !anon ||
    process.env.VERCEL_ENV === "preview" ||
    !auth ||
    !/^Bearer \S+$/i.test(auth)
  )
    return denied();
  const client = createClient(url, anon, {
    global: { headers: { Authorization: auth } },
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const {
    data: { user },
  } = await client.auth.getUser(auth.slice(7));
  if (!user) return denied();
  const { data } = await client
    .from("seasons")
    .select("id")
    .eq("id", id)
    .maybeSingle();
  return data?.id === id ? Response.json({ id }, { headers }) : denied();
}
