import { supabase } from "@/lib/supabaseClient";
import type { RtaInput } from "@/lib/rtaActions";

export async function submitRta(
  input: RtaInput,
): Promise<{
  posted: boolean;
  saved: boolean;
  summary: string;
  roomOnly: boolean;
}> {
  const {
    data: { session },
  } = await supabase.auth.getSession();
  if (!session) throw Error("Sign in to Genesis and try again.");
  const response = await fetch("/api/genesis/rta", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: "Bearer " + session.access_token,
    },
    body: JSON.stringify(input),
    signal: AbortSignal.timeout(32000),
  });
  const result = await response.json();
  if (!response.ok) {
    if (result.fallback && !input.roomOnly) {
      if (window.confirm(result.error))
        return submitRta({ ...input, roomOnly: true });
      throw Error("No post sent. Refresh when game sync is available.");
    }
    throw Error(result.error || "Refresh the board and try again.");
  }
  return result;
}
