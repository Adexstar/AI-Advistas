import { supabase } from '@/integrations/supabase/client';
import { readEdgeError } from '@/services/edgeError';

const inflight = new Map<string, string>();

/** One key for a double-clicked scope. A finished scope gets a new key next time. */
export function generationKey(scope: string): string {
  const existing = inflight.get(scope);
  if (existing) return existing;
  const key = `${scope}:${crypto.randomUUID()}`;
  inflight.set(scope, key);
  return key;
}

export function generationDone(scope: string) {
  inflight.delete(scope);
}

export async function invokeGeneration(name: string, body: Record<string, unknown>, attempts = 6) {
  let next = body;
  let last: Record<string, unknown> | null = null;
  for (let attempt = 0; attempt < attempts; attempt += 1) {
    const { data, error } = await supabase.functions.invoke(name, { body: next });
    if (error) {
      return { data: data as Record<string, unknown> | null, error: await readEdgeError(error, 'Generation failed') };
    }
    last = data as Record<string, unknown>;
    if (last?.status === 'in_flight') {
      await delay(1200);
      continue;
    }
    const requestId = (typeof last?.requestId === 'string' && last.requestId) || (typeof last?.taskUUID === 'string' && last.taskUUID) || '';
    if ((last?.status === 'pending' || last?.pending === true) && requestId) {
      next = { requestId };
      await delay(1200);
      continue;
    }
    return { data: last, error: null as string | null };
  }
  return { data: last, error: typeof last?.error === 'string' ? last.error : 'The generation is still running.' };
}

function delay(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
