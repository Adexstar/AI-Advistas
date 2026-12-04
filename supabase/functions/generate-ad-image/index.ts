import { json, requireUser } from "../_shared/guard.ts";
import { handleCharged } from "../_shared/charge.ts";
import { corsHeaders } from "npm:@supabase/supabase-js@2/cors";

// Active image route is fal FLUX schnell, or Ideogram V4 when textInImage is set.
// The Runware and OpenAI callers are kept in runwareLegacy.ts and are not used.

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  const gate = await requireUser(req);
  if (gate instanceof Response) return gate;
  try {
    return await handleCharged(req, gate.user.id, "image");
  } catch (error) {
    try {
      console.error("generate-ad-image failed");
    } catch {
      // A log must not replace the response.
    }
    const message = error instanceof Error ? error.message : "Image generation failed";
    return json({ error: message, creditsCharged: 0 }, 500);
  }
});
