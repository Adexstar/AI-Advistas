import { json, requireUser } from "../_shared/guard.ts";
import { handleCharacter } from "../_shared/characterHandler.ts";
import { corsHeaders } from "npm:@supabase/supabase-js@2/cors";

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  const gate = await requireUser(req);
  if (gate instanceof Response) return gate;
  try {
    return await handleCharacter(req, gate.user.id);
  } catch {
    try {
      console.error("generate-character failed");
    } catch {
      // A log must not replace the response.
    }
    return json({ error: "Character generation failed.", creditsCharged: 0 }, 500);
  }
});
