import { json, requireUser } from "../_shared/guard.ts";
import { buildDirectorPrompt, ENHANCE_SECRETS } from "../_shared/directorPrompt.ts";
import { firstTextProvider, inlineReferenceImages } from "../_shared/textProviders.ts";
import { corsHeaders } from "npm:@supabase/supabase-js@2/cors";

const SYSTEM = "You write one production prompt for an ad. Follow the brief exactly. Return only the prompt, with the same headings. Do not add a preamble.";
const SHOTS_SYSTEM = "Return only JSON. No markdown. Shape: {\"look\":\"\",\"lighting\":\"\",\"musicMood\":\"\",\"shots\":[{\"camera\":\"\",\"action\":\"\",\"onScreenText\":\"\",\"transition\":\"cut\"}]}. Three to six shots. onScreenText is at most six words. transition is cut, dissolve, or match cut.";
const STYLE_SYSTEM = "You describe the style of a short social ad from its caption and title only. Return only JSON. No markdown. Shape: {\"pacing\":\"fast|steady|slow\",\"textStyle\":\"\",\"sceneOrder\":[\"Product|Benefit|Proof|Offer|Before|After\"],\"direction\":\"\"}. textStyle and direction are one short sentence each. sceneOrder has two to four items.";

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  const gate = await requireUser(req);
  if (gate instanceof Response) return gate;
  const body = await req.json().catch(() => ({}));
  // A missing text key is a local fallback, not a charged miss. Check it
  // before the ledger so an unapplied migration does not block that fallback.
  if (!textConfigured()) {
    return json({ error: `Add ${ENHANCE_SECRETS.join(" or ")}.` }, 501);
  }
  const copyKey = typeof body.idempotencyKey === "string" && body.idempotencyKey ? body.idempotencyKey : crypto.randomUUID();
  const { openAdCopy, finishAdCopy } = await import("../_shared/charge.ts");
  const opened = await openAdCopy(gate.user.id, copyKey);
  if (!opened.ok) return opened.response;
  if (opened.replayPrompt) return json({ prompt: opened.replayPrompt });
  if (opened.inFlight) return json({ status: "in_flight" }, 202);

  const mode = body.mode === "video" ? "video" : "image";
  const brief = buildDirectorPrompt({
    mode,
    category: body.category ?? "generic",
    prompt: typeof body.prompt === "string" ? body.prompt : "",
    duration: Number(body.duration) || 5,
    aspect: typeof body.aspect === "string" ? body.aspect : "16:9",
  });
  const references = Array.isArray(body.references)
    ? body.references.filter((url: unknown) => typeof url === "string" && url.startsWith("http")).slice(0, 4)
    : [];
  if (body.format === "style") {
    // Reads the caption of a public ad post and describes its style. Text only.
    const text = typeof body.prompt === "string" ? body.prompt.slice(0, 2000) : "";
    try {
    const result = await complete(text, [], STYLE_SYSTEM);
    await finishAdCopy(gate.user.id, opened.ledgerId, true, { prompt: result.text });
    return json({ prompt: result.text, provider: result.provider });
  } catch (error) {
    await finishAdCopy(gate.user.id, opened.ledgerId, false);
      const message = error instanceof Error ? error.message : "Style analysis failed";
      const missing = message.includes("not configured");
      return json({ error: missing ? `Add ${ENHANCE_SECRETS.join(" or ")}.` : message }, missing ? 501 : 500);
    }
  }
  const system = body.format === "shots" ? SHOTS_SYSTEM : SYSTEM;
  const ask = body.format === "shots"
    ? `${brief}\n\nReturn the JSON shot list for this brief. The shots together last ${Number(body.duration) || 10} seconds.`
    : brief;

  try {
    const result = await complete(ask, references, system);
    await finishAdCopy(gate.user.id, opened.ledgerId, true, { prompt: result.text });
    return json({ prompt: result.text, provider: result.provider });
  } catch (error) {
    await finishAdCopy(gate.user.id, opened.ledgerId, false);
    const message = error instanceof Error ? error.message : "Enhance failed";
    const missing = message.includes("not configured");
    return json({ error: missing ? `Add ${ENHANCE_SECRETS.join(" or ")}.` : message }, missing ? 501 : 500);
  }
});

function textConfigured(): boolean {
  return Boolean(
    Deno.env.get("GROQ_API_KEY")
    || Deno.env.get("OPENAI_API_KEY")
    || Deno.env.get("GOOGLE_GEMINI_API_KEY")
    || Deno.env.get("GEMINI_API_KEY")
    || Deno.env.get("ANTHROPIC_API_KEY")
    || Deno.env.get("LOVABLE_API_KEY"),
  );
}

async function complete(brief: string, references: string[], system = SYSTEM): Promise<{ text: string; provider: string }> {
  const provider = firstTextProvider((name) => Deno.env.get(name) ?? undefined);
  if (provider === "gemini") {
    const key = Deno.env.get("GOOGLE_GEMINI_API_KEY") || Deno.env.get("GEMINI_API_KEY");
    if (key) return { text: await geminiChat(key, brief, references, system), provider };
  }
  if (provider === "groq") return { text: await chat("https://api.groq.com/openai/v1/chat/completions", Deno.env.get("GROQ_API_KEY")!, "openai/gpt-oss-120b", brief, [], system), provider: "groq" };
  if (provider === "openai") return { text: await chat("https://api.openai.com/v1/chat/completions", Deno.env.get("OPENAI_API_KEY")!, "gpt-4o-mini", brief, references, system), provider: "openai" };
  if (provider === "anthropic") return { text: await claude(Deno.env.get("ANTHROPIC_API_KEY")!, brief, system), provider: "anthropic" };
  if (provider === "lovable") return { text: await chat("https://ai.gateway.lovable.dev/v1/chat/completions", Deno.env.get("LOVABLE_API_KEY")!, "google/gemini-3.6-flash", brief, [], system), provider: "lovable" };
  throw new Error("not configured");
}

async function chat(url: string, key: string, model: string, brief: string, images: string[], system = SYSTEM): Promise<string> {
  const user = images.length
    ? [
      { type: "text", text: brief },
      ...images.map((image) => ({ type: "image_url", image_url: { url: image } })),
    ]
    : brief;
  const res = await fetch(url, {
    method: "POST",
    headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      model,
      messages: [
        { role: "system", content: system },
        { role: "user", content: user },
      ],
      temperature: 0.4,
      max_tokens: 900,
    }),
  });
  const data = await res.json().catch(() => ({}));
  const text = data?.choices?.[0]?.message?.content;
  if (!res.ok || typeof text !== "string" || !text.trim()) {
    throw new Error(data?.error?.message || `The text model returned nothing (${res.status})`);
  }
  return text.trim();
}

async function geminiChat(key: string, brief: string, images: string[], system = SYSTEM): Promise<string> {
  const parts: Array<Record<string, unknown>> = [{ text: `${system}\n\n${brief}` }];
  parts.push(...await inlineReferenceImages(images));
  const res = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.0-flash:generateContent?key=${key}`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ contents: [{ role: "user", parts }], generationConfig: { temperature: 0.4, maxOutputTokens: 900 } }),
    },
  );
  const data = await res.json().catch(() => ({}));
  const text = data?.candidates?.[0]?.content?.parts?.[0]?.text;
  if (!res.ok || typeof text !== "string" || !text.trim()) {
    throw new Error(data?.error?.message || `The text model returned nothing (${res.status})`);
  }
  return text.trim();
}

async function claude(key: string, brief: string, system = SYSTEM): Promise<string> {
  const res = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: { "x-api-key": key, "anthropic-version": "2023-06-01", "Content-Type": "application/json" },
    body: JSON.stringify({
      model: "claude-3-haiku-20240307",
      system,
      messages: [{ role: "user", content: brief }],
      max_tokens: 900,
      temperature: 0.4,
    }),
  });
  const data = await res.json().catch(() => ({}));
  const text = data?.content?.[0]?.text;
  if (!res.ok || typeof text !== "string" || !text.trim()) {
    throw new Error(data?.error?.message || `Claude returned nothing (${res.status})`);
  }
  return text.trim();
}
