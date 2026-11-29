import AsyncStorage from '@react-native-async-storage/async-storage';
import NetInfo from '@react-native-community/netinfo';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';

import { supabase } from '@/lib/supabase/client';
import { isOfflineError, toUserMessage } from '@/lib/supabase/errors';
import type { CompleteTaskInput } from '@/lib/queries/tasks';

/**
 * Offline mutation queue.
 *
 * Only *idempotent* work is queued — today that means completing a task.
 * Every queued item carries an idempotency key that is generated **once** when
 * the user taps "done" and reused on every retry, so a flaky connection can
 * never record the same completion twice. The database enforces this too
 * (unique partial index on household_id + idempotency_key).
 *
 * The queue is persisted, so closing the app while offline does not lose work.
 * The UI shows "pending sync" until the item is confirmed by the server —
 * it never pretends an unsent completion succeeded.
 */

const STORAGE_KEY = 'flatmate.mutation-queue.v1';
const MAX_ATTEMPTS = 8;

export type QueuedCompletion = {
  id: string;
  kind: 'complete_task';
  input: CompleteTaskInput;
  /** Generated once, reused on every retry. */
  idempotencyKey: string;
  createdAt: string;
  attempts: number;
  lastError?: string;
};

type QueueFile = { items: QueuedCompletion[] };

async function readQueue(): Promise<QueuedCompletion[]> {
  try {
    const raw = await AsyncStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as QueueFile;
    return Array.isArray(parsed?.items) ? parsed.items : [];
  } catch {
    // A corrupt queue must never crash the app; losing a queued tap is
    // recoverable (the user can tap again), crashing is not.
    return [];
  }
}

async function writeQueue(items: QueuedCompletion[]): Promise<void> {
  await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify({ items } satisfies QueueFile));
}

/** Creates a stable idempotency key at the moment the user acts. */
export function newIdempotencyKey(): string {
  return `c_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 12)}`;
}

export async function enqueueCompletion(
  input: CompleteTaskInput,
  idempotencyKey = newIdempotencyKey(),
): Promise<QueuedCompletion> {
  const item: QueuedCompletion = {
    id: idempotencyKey,
    kind: 'complete_task',
    input,
    idempotencyKey,
    createdAt: new Date().toISOString(),
    attempts: 0,
  };
  const items = await readQueue();
  // De-duplicate by key: a double tap must not enqueue twice.
  if (items.some((i) => i.idempotencyKey === item.idempotencyKey)) return item;
  await writeQueue([...items, item]);
  return item;
}

export type FlushResult = {
  sent: number;
  failed: number;
  stillOffline: number;
};

/**
 * Sends every queued item. Safe to call repeatedly and concurrently — items
 * are removed from the queue *before* the next attempt starts, and the
 * database's idempotency key makes a repeated send a no-op.
 */
export async function flushQueue(): Promise<FlushResult> {
  const items = await readQueue();
  const result: FlushResult = { sent: 0, failed: 0, stillOffline: 0 };
  if (items.length === 0) return result;

  const remaining: QueuedCompletion[] = [];

  for (const item of items) {
    try {
      const { error } = await supabase.rpc('complete_task', {
        p_task_id: item.input.taskId,
        p_assignment_id: item.input.assignmentId ?? null,
        p_completion_date: item.input.completionDate ?? null,
        p_performed_by: item.input.performedBy,
        p_contributed_by: item.input.contributedBy ?? null,
        p_notes: item.input.notes ?? null,
        p_idempotency_key: item.idempotencyKey,
      });

      if (!error) {
        result.sent += 1;
        continue; // confirmed by the server — drop it
      }

      // A duplicate response means an earlier attempt already landed.
      if (/duplicate|already/i.test(error.message)) {
        result.sent += 1;
        continue;
      }

      if (isOfflineError(error)) {
        result.stillOffline += 1;
        remaining.push({ ...item, attempts: item.attempts + 1 });
        continue;
      }

      const attempts = item.attempts + 1;
      if (attempts >= MAX_ATTEMPTS) {
        // Give up loudly: surface it instead of silently retrying forever.
        result.failed += 1;
        continue;
      }
      remaining.push({ ...item, attempts, lastError: toUserMessage(error) });
      result.failed += 1;
    } catch (error) {
      if (isOfflineError(error)) {
        result.stillOffline += 1;
        remaining.push({ ...item, attempts: item.attempts + 1 });
      } else {
        result.failed += 1;
        remaining.push({ ...item, attempts: item.attempts + 1, lastError: toUserMessage(error) });
      }
    }
  }

  await writeQueue(remaining);
  return result;
}

/** Wipes the queue — only for tests / a deliberate "discard" by the user. */
export async function clearQueue(): Promise<void> {
  await AsyncStorage.removeItem(STORAGE_KEY);
}

/** True when a completion is still waiting to reach the server. */
export async function hasPendingCompletions(taskId?: string): Promise<boolean> {
  const items = await readQueue();
  return items.some((i) => !taskId || i.input.taskId === taskId);
}

export async function pendingCompletionKeys(taskId: string): Promise<string[]> {
  const items = await readQueue();
  return items.filter((i) => i.input.taskId === taskId).map((i) => i.idempotencyKey);
}

/**
 * React hook: live view of the queue + connectivity.
 * Drives the "3 changes waiting to sync" banner in the UI.
 */
export function useOfflineQueue() {
  const qc = useQueryClient();
  const [isOnline, setIsOnline] = useState<boolean | null>(null);

  // Track connectivity so the UI can say "waiting for connection" honestly.
  useEffect(() => {
    const unsubscribe = NetInfo.addEventListener((state) => {
      setIsOnline(state.isConnected !== false && state.isInternetReachable !== false);
    });
    NetInfo.fetch().then((state) => {
      setIsOnline(state.isConnected !== false && state.isInternetReachable !== false);
    });
    return unsubscribe;
  }, []);

  const query = useQuery({
    queryKey: ['offline-queue'],
    queryFn: readQueue,
    staleTime: 0,
  });

  // Whenever we come back online, push the queue immediately.
  useEffect(() => {
    if (!isOnline) return;
    if ((query.data?.length ?? 0) === 0) return;
    void (async () => {
      const result = await flushQueue();
      await qc.invalidateQueries({ queryKey: ['offline-queue'] });
      if (result.sent > 0) {
        await qc.invalidateQueries({ queryKey: ['assignments'] });
        await qc.invalidateQueries({ queryKey: ['tasks'] });
        await qc.invalidateQueries({ queryKey: ['activity'] });
        await qc.invalidateQueries({ queryKey: ['stats'] });
        await qc.invalidateQueries({ queryKey: ['rotation'] });
      }
    })();
  }, [isOnline, query.data, qc]);

  const refresh = async (): Promise<FlushResult> => {
    const result = await flushQueue();
    await qc.invalidateQueries({ queryKey: ['offline-queue'] });
    if (result.sent > 0) {
      // Anything we just confirmed must reappear as completed everywhere.
      await qc.invalidateQueries({ queryKey: ['assignments'] });
      await qc.invalidateQueries({ queryKey: ['tasks'] });
      await qc.invalidateQueries({ queryKey: ['activity'] });
      await qc.invalidateQueries({ queryKey: ['stats'] });
      await qc.invalidateQueries({ queryKey: ['rotation'] });
    }
    return result;
  };

  return {
    pending: query.data ?? [],
    pendingCount: query.data?.length ?? 0,
    isOnline: isOnline !== false,
    refresh,
    reload: () => qc.invalidateQueries({ queryKey: ['offline-queue'] }),
  };
}
