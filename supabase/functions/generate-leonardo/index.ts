import { requireUser } from "../_shared/guard.ts";
import { corsHeaders } from "npm:@supabase/supabase-js@2/cors";

// Leonardo is not a priced route in the locked plan. Do not call it and do
// not hold credits. The previous caller is kept in leonardoLegacy.ts.

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  const gate = await requireUser(req);
  if (gate instanceof Response) return gate;
  return new Response(JSON.stringify({
    error: "This image generator is not available. Nothing was generated and no credits were used.",
    code: "not_allowed",
    creditsCharged: 0,
  }), { status: 501, headers: { ...corsHeaders, "Content-Type": "application/json" } });
});
