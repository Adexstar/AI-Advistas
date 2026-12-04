import { json, requireUser } from "../_shared/guard.ts";
import { handleCharged } from "../_shared/charge.ts";
import { corsHeaders } from "npm:@supabase/supabase-js@2/cors";

// Text-in-image route. Ideogram V4, expansion model None. The old Ideogram
// API caller is kept in ideogramLegacy.ts and is not used.

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  const gate = await requireUser(req);
  if (gate instanceof Response) return gate;
  try {
    return await handleCharged(req, gate.user.id, "ideogram");
  } catch (error) {
    try {
      console.error("generate-ideogram failed");
    } catch {
      // A log must not replace the response.
    }
    const message = error instanceof Error ? error.message : "Image generation failed";
    return json({ error: message, creditsCharged: 0 }, 500);
  }
});
