// Character sheet and still jobs. Checks run before the credit hold.
// The browser never sees a model id or a provider body.

import { json } from './guard.ts';
import {
  checkMediaStorage, falKey, loadSubscriptionPlan, serviceClient, settleGeneration,
} from './charge.ts';
import { ChargedError, falPollFailure, falRejectedSubmit, falStatusStep, providerSnippet, queueUrl, readAsset } from './falRequest.ts';
import { CHARACTER_EDIT_ENDPOINTS } from './falEndpoints.ts';
import { characterAssetPath, falCharacterEditBody, falCharacterSheetBody } from './characterFal.ts';
import { characterPreflight, consentOf, ownedMediaPath, type SavedCharacter } from './characterPreflight.ts';
import {
  advanceCharacterJob, decodeJob, describeCharacterOutputs, encodeJob,
  type CharacterEnvelope,
} from './characterPipeline.ts';
import { generationPath, persistOutputs, StorageFullError, isStorageFullError } from './persistOutputs.ts';
import { MESSAGES, storageFullGenerationMessage, type Tier } from './lockedPlan.ts';
import type { BeginOk, BeginResult } from './creditLedger.ts';
import { runCharged } from './runCharged.ts';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function pollIdOf(body: Record<string, unknown>): string {
  if (typeof body.requestId === 'string' && body.requestId) return body.requestId;
  if (typeof body.taskUUID === 'string' && body.taskUUID) return body.taskUUID;
  return '';
}

function tierOf(value: unknown): Tier {
  return value === 'better' || value === 'best' || value === 'good' ? value : 'good';
}

function missingTable(error: { code?: string; message?: string } | null): boolean {
  if (!error) return false;
  if (error.code === '42P01' || error.code === 'PGRST205') return true;
  const message = error.message ?? '';
  return /schema cache|does not exist|could not find the table/i.test(message);
}

async function signOwned(userId: string, path: string): Promise<string> {
  const owned = ownedMediaPath(userId, path);
  if (!owned) throw new Error('Those photos are not in your library.');
  const admin = serviceClient();
  if (!admin) throw new Error(MESSAGES.storageUnchecked);
  const { data, error } = await admin.storage.from('media-library').createSignedUrl(owned, 60 * 60);
  if (error || !data?.signedUrl) throw new Error('Those photos are not in your library.');
  return data.signedUrl;
}

async function loadCharacter(userId: string, id: string): Promise<SavedCharacter | null> {
  const admin = serviceClient();
  if (!admin) throw new Error(MESSAGES.creditsUnavailable);
  const { data, error } = await admin
    .from('characters')
    .select('id, kind, name, portrait_path, reference_paths, identity_notes, consent, hidden_at')
    .eq('id', id)
    .eq('user_id', userId)
    .maybeSingle();
  if (error) {
    if (missingTable(error)) throw new Error('Characters are not available yet.');
    throw new Error(MESSAGES.creditsUnavailable);
  }
  if (!data) return null;
  const row = data as Record<string, unknown>;
  const kind = row.kind === 'mascot' || row.kind === 'product' ? row.kind : 'person';
  const refs = Array.isArray(row.reference_paths) ? row.reference_paths.filter((item): item is string => typeof item === 'string') : [];
  return {
    id: String(row.id),
    kind,
    name: typeof row.name === 'string' ? row.name : '',
    portraitPath: typeof row.portrait_path === 'string' ? row.portrait_path : '',
    referencePaths: refs,
    identityNotes: typeof row.identity_notes === 'string' ? row.identity_notes : null,
    consent: consentOf(row.consent),
    hiddenAt: typeof row.hidden_at === 'string' ? row.hidden_at : null,
  };
}

async function submitFal(endpoint: string, input: Record<string, unknown>, prompt: string) {
  const key = falKey();
  if (!key || !endpoint) throw new ChargedError(MESSAGES.notConfigured, 'not_configured');
  let response: Response;
  try {
    response = await fetch(queueUrl(endpoint).submit, {
      method: 'POST',
      headers: { Authorization: `Key ${key}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(input),
    });
  } catch (error) {
    const raw = error instanceof Error ? error.message : '';
    throw new ChargedError(providerSnippet(raw, prompt) || 'network', 'network');
  }
  if (!response.ok) {
    const rejected = await falRejectedSubmit(response, prompt);
    throw new ChargedError(rejected.message, rejected.errorCode);
  }
  const payload = await response.json().catch(() => ({} as Record<string, unknown>));
  const requestId = typeof payload?.request_id === 'string' ? payload.request_id : '';
  if (!requestId) throw new ChargedError('Generation did not start', 'provider_error');
  return {
    requestId,
    statusUrl: typeof payload.status_url === 'string' ? payload.status_url : queueUrl(endpoint, requestId).status,
    responseUrl: typeof payload.response_url === 'string' ? payload.response_url : queueUrl(endpoint, requestId).result,
  };
}

async function pollFalOnce(job: { statusUrl: string; responseUrl: string }) {
  const key = falKey();
  if (!key || !job.statusUrl) return { state: 'failed' as const, error: 'no asset', errorCode: 'no_asset' };
  let statusResponse: Response;
  try {
    statusResponse = await fetch(job.statusUrl, { headers: { Authorization: `Key ${key}` } });
  } catch (error) {
    const raw = error instanceof Error ? error.message : '';
    throw new ChargedError(providerSnippet(raw) || 'network', 'network');
  }
  const status = statusResponse.status >= 400 ? {} : await statusResponse.json().catch(() => ({}));
  const failure = falPollFailure(statusResponse.status, status);
  if (failure) return failure;
  if (falStatusStep(statusResponse.status, status) !== 'completed') return { state: 'pending' as const };
  let resultResponse: Response;
  try {
    resultResponse = await fetch(job.responseUrl || job.statusUrl.replace(/\/status$/, ''), { headers: { Authorization: `Key ${key}` } });
  } catch (error) {
    const raw = error instanceof Error ? error.message : '';
    throw new ChargedError(providerSnippet(raw) || 'network', 'network');
  }
  if (!resultResponse.ok) return { state: 'failed' as const, error: 'no asset', errorCode: 'no_asset' };
  const payload = await resultResponse.json().catch(() => ({}));
  const asset = readAsset(payload);
  const imageUrl = asset.images?.[0];
  if (!imageUrl) return { state: 'failed' as const, error: 'no asset', errorCode: 'no_asset' };
  return { state: 'success' as const, imageUrl };
}

function pathsOf(value: unknown): string[] {
  if (!value || typeof value !== 'object') return [];
  const paths = (value as { paths?: unknown }).paths;
  return Array.isArray(paths) ? paths.filter((item): item is string => typeof item === 'string') : [];
}

export async function handleCharacter(req: Request, userId: string): Promise<Response> {
  const body = await req.json().catch(() => ({} as Record<string, unknown>)) as Record<string, unknown>;
  const pollId = pollIdOf(body);
  let plan: Awaited<ReturnType<typeof characterPreflight>> | null = null;
  let signed: string[] = [];

  if (!pollId) {
    const action = body.action;
    let character: SavedCharacter | null = null;
    if (action === 'generate_still') {
      const id = typeof body.character_id === 'string' ? body.character_id : '';
      if (!UUID_RE.test(id)) return json({ error: 'That character was not found.', code: 'not_found', creditsCharged: 0 }, 404);
      try {
        character = await loadCharacter(userId, id);
      } catch (error) {
        const message = error instanceof Error ? error.message : MESSAGES.creditsUnavailable;
        const http = message === 'Characters are not available yet.' ? 503 : 503;
        return json({ error: message, code: message === 'Characters are not available yet.' ? 'not_configured' : 'credits_unavailable', creditsCharged: 0 }, http);
      }
    }
    let subscription: Awaited<ReturnType<typeof loadSubscriptionPlan>>;
    try {
      subscription = await loadSubscriptionPlan(userId);
    } catch (error) {
      const message = error instanceof Error ? error.message : MESSAGES.creditsUnavailable;
      return json({ error: message, code: 'credits_unavailable', creditsCharged: 0 }, 503);
    }
    const characterId = typeof body.character_id === 'string' && UUID_RE.test(body.character_id)
      ? body.character_id
      : crypto.randomUUID();
    plan = characterPreflight({ userId, plan: subscription, body, character, characterId });
    if (!plan.ok) return json(plan.body, plan.http);
    try {
      signed = [];
      for (const path of plan.plan.imagePaths) signed.push(await signOwned(userId, path));
    } catch (error) {
      const message = error instanceof Error && error.message === 'Those photos are not in your library.'
        ? error.message
        : MESSAGES.storageUnchecked;
      const code = message === MESSAGES.storageUnchecked ? 'storage_unavailable' : 'invalid';
      const http = code === 'storage_unavailable' ? 503 : 400;
      return json({ error: message, code, creditsCharged: 0 }, http);
    }
  }

  const prepared = plan && plan.ok ? plan.plan : null;
  let seen: BeginOk | null = null;
  let finished: { roles: Array<'sheet' | 'portrait' | 'still'>; envelope: CharacterEnvelope } | null = null;
  let assetRecord: Record<string, unknown> | null = null;
  const outputRoles: Array<'sheet' | 'portrait' | 'still'> = [];

  const described = (data: BeginResult): BeginResult => {
    if (!data.ok) return data;
    const next = { ...data, userId, job: 'character_image', tier: data.tier ?? prepared?.tier ?? null };
    seen = next;
    return next;
  };

  const result = await runCharged({
    key: falKey,
    storage: async () => {
      const room = await checkMediaStorage(userId, 1);
      return room.ok ? { ok: true } : { ok: false, message: storageFullGenerationMessage(room.plan) };
    },
    begin: async () => {
      if (!prepared) return { ok: false, code: 'invalid', message: 'That choice is not available.' };
      const admin = serviceClient();
      if (!admin) return { ok: false, code: 'credits_unavailable', message: MESSAGES.creditsUnavailable };
      const { data, error } = await admin.rpc('begin_generation', { p_user_id: userId, p_request: prepared.ledgerRequest });
      if (error || !data) return { ok: false, code: 'credits_unavailable', message: MESSAGES.creditsUnavailable };
      return described(data as BeginResult);
    },
    attach: (ledgerId, job) => settleGeneration(userId, ledgerId, 'pending', {
      p_status: 'pending',
      p_provider_job_id: job.requestId,
      p_status_url: job.statusUrl ?? null,
      p_response_url: job.responseUrl ?? null,
    }),
    settle: (ledgerId, outcome, extra) => settleGeneration(userId, ledgerId, outcome, {
      p_status: outcome,
      p_result: extra?.result ?? null,
      p_actual_cost: extra?.actualCost ?? null,
      p_error: extra?.error ?? null,
      p_error_code: extra?.errorCode ?? null,
    }),
    submit: async (gate) => {
      if (!prepared) throw new ChargedError('That choice is not available.', 'provider_error');
      const endpoint = gate.endpoint || '';
      const prompt = prepared.firstPrompt;
      const input = prepared.references
        ? falCharacterEditBody({
          endpoint,
          prompt,
          imageUrls: signed,
          width: prepared.width,
          height: prepared.height,
        })
        : falCharacterSheetBody(prompt);
      const submitted = await submitFal(endpoint, input, prompt);
      const envelope: CharacterEnvelope = {
        kind: prepared.action,
        falStatus: submitted.statusUrl,
        falResult: submitted.responseUrl,
        portraitPrompt: prepared.portraitPrompt ?? undefined,
        characterId: prepared.characterId,
        sourcePaths: prepared.sourcePaths,
      };
      return { requestId: submitted.requestId, statusUrl: submitted.statusUrl, responseUrl: encodeJob(envelope) };
    },
    poll: async (job) => {
      const envelope = decodeJob(job.responseUrl) ?? (seen ? decodeJob(seen.responseUrl) : null);
      if (!envelope) return { state: 'failed', error: 'no asset', errorCode: 'no_asset' };
      const tier = tierOf(seen?.tier ?? prepared?.tier);
      const step = await advanceCharacterJob({
        job: { responseUrl: encodeJob(envelope) },
        attempts: 6,
        poll: pollFalOnce,
        remember: async (next) => {
          if (!seen) return;
          await settleGeneration(userId, seen.ledgerId, 'pending', {
            p_status: 'pending',
            p_response_url: encodeJob(next),
          });
        },
        submitPortrait: async (sheetUrl, prompt) => {
          const endpoint = CHARACTER_EDIT_ENDPOINTS[tier];
          const input = falCharacterEditBody({
            endpoint,
            prompt,
            imageUrls: [sheetUrl],
            width: 1024,
            height: 1024,
          });
          return submitFal(endpoint, input, prompt);
        },
      });
      if (step.state !== 'success') return step;
      finished = { roles: step.roles, envelope: step.envelope };
      outputRoles.splice(0, outputRoles.length, ...step.roles);
      assetRecord = { imageUrl: step.images[0], images: step.images };
      return { state: 'success', asset: assetRecord };
    },
    persist: async (gate, asset) => {
      const admin = serviceClient();
      const started = Date.now();
      const action = finished?.envelope.kind ?? prepared?.action ?? 'generate_still';
      const characterId = finished?.envelope.characterId ?? prepared?.characterId ?? '';
      await persistOutputs(asset, {
        userId,
        ledgerId: gate.ledgerId,
        download: (url) => fetch(url),
        upload: async (path, file, contentType, sizeBytes) => {
          if (!admin) throw new Error('no service client');
          const room = await checkMediaStorage(userId, sizeBytes);
          if (!room.ok) throw new StorageFullError(room.message);
          const stream = typeof ReadableStream !== 'undefined' && file instanceof ReadableStream;
          const { error } = await admin.storage.from('media-library').upload(path, file, {
            contentType,
            upsert: false,
            ...(stream ? { duplex: 'half' } : {}),
          });
          if (error) {
            if (isStorageFullError(error)) throw new StorageFullError();
            throw new Error('upload failed');
          }
        },
        settle: async (stored) => {
          if (!admin) throw new Error('no service client');
          const { data, error } = await admin.rpc('settle_generation', {
            p_user_id: userId,
            p_ledger_id: gate.ledgerId,
            p_status: 'success',
            p_result: stored,
          });
          const payload = data && typeof data === 'object' ? data as { ok?: boolean } : null;
          if (error || !payload || payload.ok === false) throw new Error('settle paths failed');
        },
        log: () => {
          try {
            console.log(JSON.stringify({ evt: 'generation', ledgerId: gate.ledgerId, status: 'success', errorCode: 'persist_failed', ms: Date.now() - started }));
          } catch {
            // A log must not fail the generation.
          }
        },
        pathFor: (index, extension) => {
          const role = outputRoles[index];
          if (action === 'create_sheet' && characterId && (role === 'sheet' || role === 'portrait')) {
            return characterAssetPath(userId, characterId, role, extension);
          }
          return generationPath(userId, gate.ledgerId, index, extension);
        },
      });
    },
    find: async (requestId) => {
      const admin = serviceClient();
      if (!admin) return null;
      const { data, error } = await admin.rpc('lookup_generation', { p_user_id: userId, p_provider_job_id: requestId });
      if (error || !data?.ok) return null;
      const row = described(data as BeginOk) as BeginOk;
      return row;
    },
  }, pollId || undefined);

  if (result.http !== 200) return json(result.body, result.http);
  const envelope = finished?.envelope ?? (seen ? decodeJob(seen.responseUrl) : null);
  const freshPaths = pathsOf(assetRecord);
  const paths = freshPaths.length ? freshPaths : pathsOf(seen?.result);
  const describedPaths = describeCharacterOutputs({
    action: envelope?.kind ?? prepared?.action ?? 'generate_still',
    paths,
    roles: finished?.roles ?? [],
    sourcePaths: envelope?.sourcePaths ?? prepared?.sourcePaths ?? [],
  });
  const admin = serviceClient();
  const previews: Record<string, string> = {};
  if (admin) {
    const pairs: Array<[string, string | undefined]> = [
      ['portrait', describedPaths.portraitPath],
      ['sheet', describedPaths.sheetPath],
      ['still', describedPaths.stillPath],
    ];
    for (const [key, path] of pairs) {
      if (!path) continue;
      const signedUrl = await admin.storage.from('media-library').createSignedUrl(path, 60 * 60);
      if (signedUrl.data?.signedUrl) previews[key] = signedUrl.data.signedUrl;
    }
  }
  return json({
    ...result.body,
    characterId: envelope?.characterId ?? prepared?.characterId,
    ...(describedPaths.portraitPath ? { portraitPath: describedPaths.portraitPath } : {}),
    ...(describedPaths.sheetPath ? { sheetPath: describedPaths.sheetPath } : {}),
    ...(describedPaths.stillPath ? { stillPath: describedPaths.stillPath } : {}),
    referencePaths: describedPaths.referencePaths,
    ...(Object.keys(previews).length ? { previews } : {}),
  }, 200);
}
