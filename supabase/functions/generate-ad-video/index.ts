import { json, requireUser } from "../_shared/guard.ts";
import { handleCharged } from "../_shared/charge.ts";
import { corsHeaders } from "npm:@supabase/supabase-js@2/cors";

// Active video route. The Runware caller is kept in runwareLegacy.ts and is
// not used. A status poll (requestId or taskUUID) does not open a new hold.

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  const gate = await requireUser(req);
  if (gate instanceof Response) return gate;
  try {
    return await handleCharged(req, gate.user.id, "video");
  } catch (error) {
    try {
      console.error("generate-ad-video failed");
    } catch {
      // A log must not replace the response.
    }
    const message = error instanceof Error ? error.message : "Video generation failed";
    return json({ error: message, creditsCharged: 0 }, 500);
  }
});
