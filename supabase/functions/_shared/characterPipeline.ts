// One charged character job. A sheet is followed by a clean portrait.
// Resume reads the private envelope and does not start the sheet again.

export const JOB_PREFIX = 'character-job:';

export interface CharacterEnvelope {
  kind: 'create_sheet' | 'generate_still';
  stage?: 'portrait';
  falStatus: string;
  falResult: string;
  sheetUrl?: string;
  portraitPrompt?: string;
  characterId: string;
  sourcePaths?: string[];
}

export type PollStep =
  | { state: 'pending' }
  | { state: 'failed'; error: string; errorCode: string }
  | { state: 'success'; imageUrl: string };

export function encodeJob(envelope: CharacterEnvelope): string {
  return JOB_PREFIX + JSON.stringify(envelope);
}

export function decodeJob(value: string | undefined | null): CharacterEnvelope | null {
  if (!value || !value.startsWith(JOB_PREFIX)) return null;
  try {
    const parsed = JSON.parse(value.slice(JOB_PREFIX.length)) as CharacterEnvelope;
    if (parsed.kind !== 'create_sheet' && parsed.kind !== 'generate_still') return null;
    if (typeof parsed.falStatus !== 'string' || typeof parsed.falResult !== 'string') return null;
    if (!parsed.falStatus || !parsed.falResult || typeof parsed.characterId !== 'string') return null;
    return parsed;
  } catch {
    return null;
  }
}

export function describeCharacterOutputs(input: {
  action: 'create_sheet' | 'generate_still';
  paths: string[];
  roles: Array<'sheet' | 'portrait' | 'still'>;
  sourcePaths: string[];
}): { portraitPath?: string; sheetPath?: string; stillPath?: string; referencePaths: string[] } {
  const byRole = new Map<string, string>();
  const named = new Set<string>();
  for (const path of input.paths) {
    if (/\/sheet\.[a-z0-9]+$/i.test(path)) {
      byRole.set('sheet', path);
      named.add(path);
    }
    if (/\/portrait\.[a-z0-9]+$/i.test(path)) {
      byRole.set('portrait', path);
      named.add(path);
    }
  }
  input.roles.forEach((role, index) => {
    const path = input.paths[index];
    if (!path || named.has(path) || byRole.has(role)) return;
    byRole.set(role, path);
  });
  const sheetPath = byRole.get('sheet');
  const portraitPath = byRole.get('portrait');
  const stillPath = byRole.get('still') ?? (input.action === 'generate_still' ? input.paths[0] : undefined);
  const referencePaths = [...input.sourcePaths];
  if (sheetPath && !referencePaths.includes(sheetPath)) referencePaths.push(sheetPath);
  return { portraitPath, sheetPath, stillPath, referencePaths };
}

export async function advanceCharacterJob(input: {
  job: { responseUrl?: string };
  attempts: number;
  gapMs?: number;
  sleep?: (ms: number) => Promise<void>;
  poll: (job: { statusUrl: string; responseUrl: string }) => Promise<PollStep>;
  submitPortrait?: (sheetUrl: string, prompt: string) => Promise<{ requestId: string; statusUrl: string; responseUrl: string }>;
  remember: (envelope: CharacterEnvelope) => Promise<void>;
}): Promise<
  | { state: 'pending' }
  | { state: 'failed'; error: string; errorCode: string }
  | { state: 'success'; images: string[]; roles: Array<'sheet' | 'portrait' | 'still'>; envelope: CharacterEnvelope }
> {
  const envelope = decodeJob(input.job.responseUrl);
  if (!envelope) return { state: 'failed', error: 'no asset', errorCode: 'no_asset' };
  const sleep = input.sleep ?? ((ms: number) => new Promise((resolve) => setTimeout(resolve, ms)));
  const gap = input.gapMs ?? 1200;
  const attempts = Math.max(1, input.attempts);

  const until = async (statusUrl: string, responseUrl: string): Promise<PollStep> => {
    for (let attempt = 0; attempt < attempts; attempt += 1) {
      if (attempt > 0) await sleep(gap);
      const step = await input.poll({ statusUrl, responseUrl });
      if (step.state !== 'pending') return step;
    }
    return { state: 'pending' };
  };

  if (envelope.kind === 'generate_still') {
    const step = await until(envelope.falStatus, envelope.falResult);
    if (step.state !== 'success') return step;
    return { state: 'success', images: [step.imageUrl], roles: ['still'], envelope };
  }

  if (envelope.stage === 'portrait') {
    if (!envelope.sheetUrl) return { state: 'failed', error: 'no asset', errorCode: 'no_asset' };
    const step = await until(envelope.falStatus, envelope.falResult);
    if (step.state !== 'success') return step;
    return { state: 'success', images: [envelope.sheetUrl, step.imageUrl], roles: ['sheet', 'portrait'], envelope };
  }

  const sheet = await until(envelope.falStatus, envelope.falResult);
  if (sheet.state !== 'success') return sheet;
  if (!input.submitPortrait || !envelope.portraitPrompt) {
    return { state: 'failed', error: 'no asset', errorCode: 'no_asset' };
  }
  const portrait = await input.submitPortrait(sheet.imageUrl, envelope.portraitPrompt);
  const next: CharacterEnvelope = {
    ...envelope,
    stage: 'portrait',
    falStatus: portrait.statusUrl,
    falResult: portrait.responseUrl,
    sheetUrl: sheet.imageUrl,
  };
  await input.remember(next);
  const done = await until(portrait.statusUrl, portrait.responseUrl);
  if (done.state !== 'success') return done;
  return { state: 'success', images: [sheet.imageUrl, done.imageUrl], roles: ['sheet', 'portrait'], envelope: next };
}
