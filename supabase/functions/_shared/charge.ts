// Edge glue. The key is read here and nowhere else. The provider is called
// only after begin_generation commits, and never when the key is missing.

import { createClient } from "npm:@supabase/supabase-js@2";
import { json } from "./guard.ts";
import { chargeablePhotos, MEDIA_STORAGE_BYTES, MESSAGES, storageFullGenerationMessage, storageFullNotice, subscriptionPlan, type PlanSlug } from "./lockedPlan.ts";
import { characterIdOf, prepareCharacterVideo, type CharacterRow } from "./characterVideo.ts";
import { publicFigureFields } from "./characterGuard.ts";
import { ownedMediaPath } from "./characterPreflight.ts";
import { inspectTalkingRequest, prepareTalkingSpeech, talkingAvatarBody } from "./talkingVideo.ts";
import { ChargedError, falImageBody, falPollFailure, falRejectedSubmit, falStatusStep, falVideoBody, providerSnippet, queueUrl, readAsset, videoJobOptions } from "./falRequest.ts";
import { quoteOf, type BeginOk, type BeginResult } from "./creditLedger.ts";
import { StorageFullError, isStorageFullError, persistOutputs } from "./persistOutputs.ts";
import { runCharged } from "./runCharged.ts";

export function falKey(): string | null {
  const value = Deno.env.get("FAL_KEY");
  return value && value.trim() ? value.trim() : null;
}

function service() {
  const url = Deno.env.get("SUPABASE_URL");
  const key = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!url || !key) return null;
  return createClient(url, key, { auth: { persistSession: false } });
}

export function serviceClient() {
  return service();
}

/** Active subscription mapped the same way as private.mapped_plan. */
export async function loadSubscriptionPlan(userId: string): Promise<PlanSlug> {
  const admin = service();
  if (!admin) throw new Error(MESSAGES.creditsUnavailable);
  const { data, error } = await admin
    .from("subscriptions")
    .select("plan, status, current_period_end")
    .eq("user_id", userId)
    .order("current_period_end", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (error) throw new Error(MESSAGES.creditsUnavailable);
  return subscriptionPlan(data);
}

function httpUrls(value: unknown): string[] {
  if (typeof value === "string") return value.startsWith("http") ? [value] : [];
  if (!Array.isArray(value)) return [];
  return value.flatMap((item) => {
    if (typeof item === "string") return item.startsWith("http") ? [item] : [];
    if (item && typeof item === "object" && typeof (item as { url?: string }).url === "string") {
      const url = (item as { url: string }).url;
      return url.startsWith("http") ? [url] : [];
    }
    return [];
  });
}

function unique(urls: string[]): string[] {
  return [...new Set(urls)];
}

function missingCharacterTable(error: { code?: string; message?: string } | null): boolean {
  if (!error) return false;
  if (error.code === "42P01" || error.code === "PGRST205") return true;
  return /schema cache|does not exist|could not find the table/i.test(error.message ?? "");
}

/** Owner's active character. Service role bypasses RLS, so user_id and hidden_at are filtered here. */
async function loadActiveCharacter(userId: string, characterId: string): Promise<CharacterRow | null> {
  const admin = service();
  if (!admin) throw new Error(MESSAGES.creditsUnavailable);
  const { data, error } = await admin
    .from("characters")
    .select("id, user_id, kind, name, portrait_path, reference_paths, identity_notes, consent, hidden_at")
    .eq("id", characterId)
    .eq("user_id", userId)
    .is("hidden_at", null)
    .maybeSingle();
  if (error) {
    if (missingCharacterTable(error)) throw new Error("Characters are not available yet.");
    throw new Error(MESSAGES.creditsUnavailable);
  }
  if (!data) return null;
  const row = data as Record<string, unknown>;
  const refs = Array.isArray(row.reference_paths) ? row.reference_paths.filter((item): item is string => typeof item === "string") : [];
  return {
    id: String(row.id),
    user_id: typeof row.user_id === "string" ? row.user_id : "",
    kind: typeof row.kind === "string" ? row.kind : "",
    name: typeof row.name === "string" ? row.name : "",
    portrait_path: typeof row.portrait_path === "string" ? row.portrait_path : "",
    reference_paths: refs,
    identity_notes: typeof row.identity_notes === "string" ? row.identity_notes : null,
    consent: row.consent && typeof row.consent === "object" ? row.consent as CharacterRow["consent"] : null,
    hidden_at: typeof row.hidden_at === "string" ? row.hidden_at : null,
  };
}

async function signCharacterPath(userId: string, path: string): Promise<string> {
  const owned = ownedMediaPath(userId, path);
  if (!owned) throw new Error("Those photos are not in your library.");
  const admin = service();
  if (!admin) throw new Error(MESSAGES.storageUnchecked);
  const { data, error } = await admin.storage.from("media-library").createSignedUrl(owned, 60 * 60);
  if (error || !data?.signedUrl) throw new Error("Those photos are not in your library.");
  return data.signedUrl;
}

export async function handleCharged(req: Request, userId: string, kind: "image" | "video" | "ideogram"): Promise<Response> {
  const body = await req.json().catch(() => ({} as Record<string, unknown>));
  const pollId = typeof body.requestId === "string" && body.requestId
    ? body.requestId
    : typeof body.taskUUID === "string" && body.taskUUID
      ? body.taskUUID
      : "";
  const prompt = String(body.prompt || body.product || "").trim();
  const listed = unique([...httpUrls(body.references), ...httpUrls(body.image_urls), ...httpUrls(body.images)]);
  const photos = chargeablePhotos({
    references: listed,
    firstFrame: httpUrls(body.firstFrame)[0],
    lastFrame: httpUrls(body.lastFrame)[0],
    imageUrl: httpUrls(body.imageUrl)[0],
  });
  const referenceVideos = unique([...httpUrls(body.referenceVideos), ...httpUrls(body.referenceVideoUrls)]);
  const sourceVideo = httpUrls(body.videoUrl)[0] || httpUrls(body.sourceVideo)[0] || httpUrls(body.videos)[0] || "";
  const motion = kind === "video" && body.mode === "motion";
  const talking = kind === "video" && body.mode === "talking";
  const talkingInput = talking && !pollId ? inspectTalkingRequest(body) : null;
  if (talkingInput && talkingInput.ok === false) {
    return json({ error: talkingInput.error, code: talkingInput.code, creditsCharged: 0 }, talkingInput.http);
  }
  const orientation = body.characterOrientation === "video" || body.character_orientation === "video"
    ? "video"
    : body.characterOrientation === "image" || body.character_orientation === "image"
      ? "image"
      : "";
  const keepOriginalSound = body.keepOriginalSound === false || body.keep_original_sound === false ? false : true;
  const videoOptions = videoJobOptions(body);
  const images = photos.imageCount >= 2
    ? photos.references
    : photos.first
      ? (photos.last && photos.last !== photos.first ? [photos.first, photos.last] : [photos.first])
      : [];
  const textInImage = kind === "ideogram" || body.textInImage === true;
  const speed: 'turbo' | 'balanced' = body.speed === "balanced" || body.speed === "BALANCED" ? "balanced" : "turbo";
  const request = {
    job: kind === "video" ? "video" : "image",
    tier: talkingInput && talkingInput.ok
      ? talkingInput.tier
      : (typeof body.tier === "string" && body.tier ? body.tier.toLowerCase() : "good"),
    resolution: body.resolution === "720p" || body.resolution === "480p" ? body.resolution : (body.resolution ? String(body.resolution) : "480p"),
    duration: talkingInput && talkingInput.ok ? talkingInput.duration : (body.duration ?? 5),
    imageCount: motion || talking ? 1 : (sourceVideo || referenceVideos.length ? 0 : photos.imageCount),
    videoCount: motion || talking ? 0 : (sourceVideo && referenceVideos.length === 0 && photos.imageCount < 2 ? 1 : 0),
    referenceVideoCount: motion || talking ? 0 : (referenceVideos.length > 0 || (sourceVideo && photos.imageCount >= 2) ? 1 : 0),
    ...(motion ? { mode: "motion", characterOrientation: orientation } : {}),
    ...(talkingInput && talkingInput.ok ? { mode: "talking" as const, script: talkingInput.script } : {}),
    textInImage,
    speed,
    width: Number(body.width) || 1024,
    height: Number(body.height) || 1024,
    quantity: Number(body.count || body.outputs || body.num_images) || 1,
    idempotencyKey: typeof body.idempotencyKey === "string" ? body.idempotencyKey : "",
    scopeKey: typeof body.scopeKey === "string" ? body.scopeKey : "",
    prompt,
  };

  if (!pollId && !prompt && !motion && !talking) return json({ error: MESSAGES.prompt, creditsCharged: 0 }, 400);

  let providerPrompt = talkingInput && talkingInput.ok ? talkingInput.prompt : prompt;
  let providerElements: Array<{ frontalImageUrl: string; referenceImageUrls: string[] }> | undefined;
  let motionImage = photos.first || httpUrls(body.imageUrl)[0] || "";
  let motionVideo = sourceVideo;
  let talkingImage = "";
  let talkingAudio = "";
  if (motion && !pollId && !((typeof body.characterId === "string" && body.characterId.trim()) || (typeof body.character_id === "string" && body.character_id.trim()))) {
    const figure = publicFigureFields([prompt]);
    if (figure) return json({ error: figure, code: "not_allowed", creditsCharged: 0 }, 400);
  }
  if (kind === "video" && !pollId) {
    const rawCharacterId = typeof body.characterId === "string"
      ? body.characterId.trim()
      : typeof body.character_id === "string"
        ? body.character_id.trim()
        : "";
    if (rawCharacterId) {
      if (!characterIdOf({ characterId: rawCharacterId })) {
        return json({ error: "That character was not found.", code: "not_found", creditsCharged: 0 }, 404);
      }
      try {
        const prepared = await prepareCharacterVideo({
          userId,
          characterId: rawCharacterId,
          prompt,
          load: loadActiveCharacter,
          sign: (path) => signCharacterPath(userId, path),
        });
        if (!prepared.ok) return json(prepared.body, prepared.http);
        providerPrompt = prepared.prompt;
        providerElements = prepared.elements;
        if (motion && !motionImage.startsWith("http") && prepared.elements[0]?.frontalImageUrl) {
          motionImage = prepared.elements[0].frontalImageUrl;
        }
        if (talking && !talkingImage.startsWith("http") && prepared.elements[0]?.frontalImageUrl) {
          talkingImage = prepared.elements[0].frontalImageUrl;
        }
      } catch (error) {
        const message = error instanceof Error ? error.message : MESSAGES.creditsUnavailable;
        const missing = message === "Characters are not available yet.";
        return json({
          error: message,
          code: missing ? "not_configured" : "credits_unavailable",
          creditsCharged: 0,
        }, 503);
      }
    }
  }

  if (motion && !pollId) {
    const imagePath = typeof body.imagePath === "string" ? body.imagePath : typeof body.characterImagePath === "string" ? body.characterImagePath : "";
    const videoPath = typeof body.videoPath === "string" ? body.videoPath : typeof body.referenceVideoPath === "string" ? body.referenceVideoPath : "";
    try {
      if (imagePath) motionImage = await signCharacterPath(userId, imagePath);
      if (videoPath) motionVideo = await signCharacterPath(userId, videoPath);
    } catch (error) {
      const message = error instanceof Error ? error.message : "Those photos are not in your library.";
      return json({ error: message, code: "invalid", creditsCharged: 0 }, 400);
    }
    if (!motionImage.startsWith("http") && providerElements?.[0]?.frontalImageUrl) {
      motionImage = providerElements[0].frontalImageUrl;
    }
    if (!motionImage.startsWith("http") || !motionVideo.startsWith("http")) {
      return json({
        error: motionVideo.startsWith("http") ? "Add a character image." : "Add a reference video.",
        code: "not_allowed",
        creditsCharged: 0,
      }, 400);
    }
  }

  if (talking && talkingInput && talkingInput.ok && !pollId) {
    try {
      if (talkingInput.imagePath && !talkingImage.startsWith("http")) talkingImage = await signCharacterPath(userId, talkingInput.imagePath);
      if (talkingInput.audioPath) talkingAudio = await signCharacterPath(userId, talkingInput.audioPath);
    } catch (error) {
      const message = error instanceof Error ? error.message : "Those photos are not in your library.";
      return json({ error: message, code: "invalid", creditsCharged: 0 }, 400);
    }
    if (!talkingImage.startsWith("http")) {
      return json({ error: MESSAGES.talkingPortrait, code: "invalid", creditsCharged: 0 }, 400);
    }
    if (!talkingInput.script && !talkingAudio.startsWith("http")) {
      return json({ error: MESSAGES.talkingSource, code: "not_allowed", creditsCharged: 0 }, 400);
    }
  }

  const described = (data: BeginResult): BeginResult => {
    if (!data.ok) return data;
    const tier = data.tier !== undefined ? data.tier : request.job === "video" ? request.tier : null;
    return { ...data, userId, job: request.job, tier };
  };

  const result = await runCharged({
    key: falKey,
    begin: async () => {
      const admin = service();
      if (!admin) return { ok: false, code: "credits_unavailable", message: MESSAGES.creditsUnavailable };
      const { data, error } = await admin.rpc("begin_generation", { p_user_id: userId, p_request: request });
      if (error || !data) return { ok: false, code: "credits_unavailable", message: MESSAGES.creditsUnavailable };
      return described(data as BeginResult);
    },
    attach: (ledgerId, job) => requireSettle(userId, ledgerId, "pending", {
      p_status: "pending",
      p_provider_job_id: job.requestId,
      p_status_url: job.statusUrl ?? null,
      p_response_url: job.responseUrl ?? null,
    }),
    settle: (ledgerId, outcome, extra) => requireSettle(userId, ledgerId, outcome, {
      p_status: outcome,
      p_result: extra?.result ?? null,
      p_actual_cost: extra?.actualCost ?? null,
      p_error: extra?.error ?? null,
      p_error_code: extra?.errorCode ?? null,
    }),
    submit: async (gate) => {
      const key = falKey();
      if (!key || !gate.endpoint) throw new ChargedError(MESSAGES.notConfigured, "not_configured");
      const quote = quoteOf(gate);
      let avatarAudio = talkingAudio;
      if (talking && talkingInput && talkingInput.ok && talkingInput.script) {
        const speechKey = falKey();
        if (!speechKey) throw new ChargedError(MESSAGES.notConfigured, "not_configured");
        avatarAudio = await prepareTalkingSpeech({
          script: talkingInput.script,
          voiceId: talkingInput.voiceId,
          key: speechKey,
        });
      }
      const input = talking
        ? talkingAvatarBody({
          imageUrl: talkingImage,
          audioUrl: avatarAudio,
          prompt: talkingInput && talkingInput.ok ? talkingInput.prompt : '',
        })
        : kind === "video" && !textInImage
        ? falVideoBody(quote, {
          prompt: providerPrompt,
          images: motion ? [motionImage] : images,
          videoUrl: motion ? motionVideo : sourceVideo,
          speed: request.speed,
          elements: providerElements,
          characterOrientation: motion && (orientation === "video" || orientation === "image") ? orientation : undefined,
          keepOriginalSound: motion ? keepOriginalSound : undefined,
          aspectRatio: videoOptions.aspectRatio,
          generateAudio: videoOptions.generateAudio,
        })
        : falImageBody(quote, { prompt, images, speed: request.speed === "balanced" ? "balanced" : "turbo" });
      let response: Response;
      try {
        response = await fetch(queueUrl(gate.endpoint).submit, {
          method: "POST",
          headers: { Authorization: `Key ${key}`, "Content-Type": "application/json" },
          body: JSON.stringify(input),
        });
      } catch (error) {
        const raw = error instanceof Error ? error.message : "";
        throw new ChargedError(providerSnippet(raw, prompt) || "network", "network");
      }
      if (!response.ok) {
        const rejected = await falRejectedSubmit(response, providerPrompt);
        throw new ChargedError(rejected.message, rejected.errorCode);
      }
      const payload = await response.json().catch(() => ({}));
      const requestId = typeof payload?.request_id === "string" ? payload.request_id : "";
      if (!requestId) throw new ChargedError("Generation did not start", "provider_error");
      return {
        requestId,
        statusUrl: typeof payload.status_url === "string" ? payload.status_url : queueUrl(gate.endpoint, requestId).status,
        responseUrl: typeof payload.response_url === "string" ? payload.response_url : queueUrl(gate.endpoint, requestId).result,
      };
    },
    poll: (job) => pollFal(job, kind === "video" ? 4 : 8),
    storage: async () => {
      const room = await storageRoom(userId, 1);
      return room.ok ? { ok: true } : { ok: false, message: storageFullGenerationMessage(room.plan) };
    },
    persist: (gate, asset) => persistGeneration(userId, gate, asset),
    find: async (requestId) => {
      const admin = service();
      if (!admin) return null;
      const { data, error } = await admin.rpc("lookup_generation", { p_user_id: userId, p_provider_job_id: requestId });
      if (error || !data?.ok) return null;
      return described(data as BeginOk) as BeginOk;
    },
  }, pollId || undefined);

  return json(result.body, result.http);
}

async function pollFal(job: { requestId: string; statusUrl?: string; responseUrl?: string }, attempts: number) {
  const key = falKey();
  if (!key || !job.statusUrl) return { state: "failed" as const, error: "no asset", errorCode: "no_asset" as const };
  for (let attempt = 0; attempt < attempts; attempt += 1) {
    if (attempt > 0) await new Promise((resolve) => setTimeout(resolve, 1200));
    let statusResponse: Response;
    try {
      statusResponse = await fetch(job.statusUrl, { headers: { Authorization: `Key ${key}` } });
    } catch (error) {
      const raw = error instanceof Error ? error.message : "";
      throw new ChargedError(providerSnippet(raw) || "network", "network");
    }
    const status = statusResponse.status >= 400 ? {} : await statusResponse.json().catch(() => ({}));
    const failure = falPollFailure(statusResponse.status, status);
    if (failure) return failure;
    if (falStatusStep(statusResponse.status, status) === "completed") {
      let resultResponse: Response;
      try {
        resultResponse = await fetch(job.responseUrl || job.statusUrl.replace(/\/status$/, ""), { headers: { Authorization: `Key ${key}` } });
      } catch (error) {
        const raw = error instanceof Error ? error.message : "";
        throw new ChargedError(providerSnippet(raw) || "network", "network");
      }
      if (!resultResponse.ok) return { state: "failed" as const, error: "no asset", errorCode: "no_asset" as const };
      const payload = await resultResponse.json().catch(() => ({}));
      const asset = readAsset(payload);
      if (!asset.videoUrl && !asset.images?.length) return { state: "failed" as const, error: "no asset", errorCode: "no_asset" as const };
      return {
        state: "success" as const,
        asset: { videoUrl: asset.videoUrl, imageUrl: asset.images?.[0], images: asset.images },
        actualCost: asset.actualCost,
      };
    }
  }
  return { state: "pending" as const };
}

function planOf(value: unknown): PlanSlug {
  return value === "starter" || value === "pro" ? value : "free";
}

export type StorageRoom = { ok: true; plan: PlanSlug } | { ok: false; plan: PlanSlug; message: string };

export async function checkMediaStorage(userId: string, incomingBytes = 1): Promise<StorageRoom> {
  return storageRoom(userId, incomingBytes);
}

async function storageRoom(userId: string, incomingBytes = 1): Promise<StorageRoom> {
  const admin = service();
  if (!admin) throw new Error(MESSAGES.storageUnchecked);
  const { data: subscription, error: subscriptionError } = await admin
    .from("subscriptions")
    .select("plan")
    .eq("user_id", userId)
    .eq("status", "active")
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (subscriptionError) throw new Error(MESSAGES.storageUnchecked);
  const plan = planOf(subscription?.plan);
  const bucket = admin.storage.from("media-library");
  const pendingFolders = [userId];
  const visitedFolders = new Set<string>();
  let usedBytes = 0;

  while (pendingFolders.length > 0) {
    const path = pendingFolders.pop();
    if (path === undefined || visitedFolders.has(path)) continue;
    visitedFolders.add(path);
    let offset = 0;
    while (true) {
      const { data, error } = await bucket.list(path, { limit: 100, offset });
      if (error) throw new Error(MESSAGES.storageUnchecked);
      const entries = data ?? [];
      for (const entry of entries) {
        if (!entry.id) {
          if (!entry.name || entry.name === "." || entry.name === ".." || entry.name.includes("/")) {
            throw new Error(MESSAGES.storageUnchecked);
          }
          pendingFolders.push(`${path}/${entry.name}`);
          continue;
        }
        const rawSize = entry.metadata && typeof entry.metadata === "object"
          ? (entry.metadata as { size?: unknown }).size
          : undefined;
        const size = typeof rawSize === "number" ? rawSize : typeof rawSize === "string" ? Number(rawSize) : Number.NaN;
        if (!Number.isFinite(size) || size < 0) throw new Error(MESSAGES.storageUnchecked);
        usedBytes += size;
      }
      if (entries.length < 100) break;
      offset += 100;
    }
  }

  const requiredBytes = Math.max(1, Number.isFinite(incomingBytes) ? incomingBytes : 1);
  if (usedBytes + requiredBytes <= MEDIA_STORAGE_BYTES[plan]) return { ok: true, plan };
  return { ok: false, plan, message: storageFullNotice(plan).message };
}

function logPersistFailure(userId: string, gate: BeginOk, started: number): void {
  try {
    console.log(JSON.stringify({
      evt: "generation",
      ledgerId: gate.ledgerId,
      userId: gate.userId ?? userId,
      job: gate.job ?? null,
      tier: gate.tier ?? null,
      status: "success",
      errorCode: "persist_failed",
      ms: Math.max(0, Date.now() - started),
    }));
  } catch {
    // A log must never fail the generation.
  }
}

async function persistGeneration(userId: string, gate: BeginOk, asset: unknown): Promise<void> {
  const started = Date.now();
  const admin = service();
  await persistOutputs(asset, {
    userId,
    ledgerId: gate.ledgerId,
    download: (url) => fetch(url),
    upload: async (path, body, contentType, sizeBytes) => {
      if (!admin) throw new Error("no service client");
      const room = await storageRoom(userId, sizeBytes);
      if (!room.ok) throw new StorageFullError(room.message);
      const stream = typeof ReadableStream !== "undefined" && body instanceof ReadableStream;
      const { error } = await admin.storage.from("media-library").upload(path, body, {
        contentType,
        upsert: false,
        ...(stream ? { duplex: "half" } : {}),
      });
      if (error) {
        if (isStorageFullError(error)) throw new StorageFullError();
        throw new Error("upload failed");
      }
    },
    settle: async (result) => {
      if (!admin) throw new Error("no service client");
      const { data, error } = await admin.rpc("settle_generation", {
        p_user_id: userId,
        p_ledger_id: gate.ledgerId,
        p_status: "success",
        p_result: result,
      });
      const payload = data && typeof data === "object" ? data as { ok?: boolean } : null;
      if (error || !payload || payload.ok === false) throw new Error("settle paths failed");
    },
    log: () => logPersistFailure(userId, gate, started),
  });
}

export async function settleGeneration(userId: string, ledgerId: string, outcome: string, args: Record<string, unknown>): Promise<void> {
  return requireSettle(userId, ledgerId, outcome, args);
}

async function requireSettle(userId: string, ledgerId: string, outcome: string, args: Record<string, unknown>): Promise<void> {
  const admin = service();
  const { data, error } = admin
    ? await admin.rpc("settle_generation", { p_user_id: userId, p_ledger_id: ledgerId, ...args })
    : { data: null, error: { message: "no service client" } };
  const payload = data && typeof data === "object" ? data as { ok?: boolean; message?: string } : null;
  if (!admin || error || !payload || payload.ok === false) {
    const raw = error && typeof error === "object" && "message" in error ? (error as { message?: unknown }).message : "";
    const message = (typeof raw === "string" && raw) || payload?.message || "settle_generation failed";
    console.error("settle_generation failed", { ledgerId, outcome, message });
    throw new Error(message);
  }
}

export async function openAdCopy(userId: string, idempotencyKey: string): Promise<
  | { ok: true; ledgerId: string; replayPrompt: string | null; inFlight: boolean }
  | { ok: false; response: Response }
> {
  const admin = service();
  if (!admin) return { ok: false, response: json({ error: MESSAGES.creditsUnavailable, code: "credits_unavailable" }, 503) };
  const { data, error } = await admin.rpc("begin_generation", {
    p_user_id: userId,
    p_request: { job: "ad_copy", idempotencyKey },
  });
  if (error || !data?.ok) return { ok: false, response: json({ error: MESSAGES.creditsUnavailable, code: "credits_unavailable" }, 503) };
  const prompt = typeof data.result?.prompt === "string" ? data.result.prompt : null;
  return { ok: true, ledgerId: data.ledgerId, replayPrompt: data.replay && data.status === "success" ? prompt : null, inFlight: data.inFlight === true };
}

export async function finishAdCopy(userId: string, ledgerId: string, ok: boolean, result?: Record<string, unknown>) {
  const admin = service();
  if (!admin || !ledgerId) return;
  await admin.rpc("settle_generation", {
    p_user_id: userId,
    p_ledger_id: ledgerId,
    p_status: ok ? "success" : "failed",
    p_result: result ?? null,
    p_error: ok ? null : "The text was not written.",
  });
}

export async function allowAdCopy(userId: string, idempotencyKey: string | null): Promise<Response | null> {
  const admin = service();
  if (!admin) return json({ error: MESSAGES.creditsUnavailable, code: "credits_unavailable" }, 503);
  const { data, error } = await admin.rpc("begin_generation", {
    p_user_id: userId,
    p_request: { job: "ad_copy", idempotencyKey: idempotencyKey || crypto.randomUUID() },
  });
  if (error || !data?.ok) return json({ error: MESSAGES.creditsUnavailable, code: "credits_unavailable" }, 503);
  await admin.rpc("settle_generation", { p_user_id: userId, p_ledger_id: data.ledgerId, p_status: "success" });
  return null;
}
