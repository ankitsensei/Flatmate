import AsyncStorage from '@react-native-async-storage/async-storage';
import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';

import { useHouseholds, type MyHousehold } from '@/lib/queries/household';

/**
 * The household every screen is currently working against.
 *
 * A user may belong to several flats; this provider remembers the last one
 * they picked (so the app opens where they left it) and keeps it consistent
 * across the whole navigation tree. RLS still enforces access server-side —
 * this is a convenience, not a security boundary.
 */

const STORAGE_KEY = 'flatmate.active-household.v1';

type ActiveHouseholdContextValue = {
  households: MyHousehold[];
  active: MyHousehold | null;
  activeId: string | null;
  isLoading: boolean;
  select: (householdId: string) => Promise<void>;
  /** Adds/refreshes the list and picks a sensible default if none is chosen. */
  reload: () => Promise<void>;
  /** True when the user has no household yet (onboarding needed). */
  needsHousehold: boolean;
};

const ActiveHouseholdContext = createContext<ActiveHouseholdContextValue | null>(null);

export function ActiveHouseholdProvider({
  userId,
  children,
}: {
  userId: string | undefined;
  children: React.ReactNode;
}) {
  const householdsQuery = useHouseholds(userId);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [isReady, setIsReady] = useState(false);

  // The query already de-duplicates, but this provider is the single source
  // every screen reads from. De-duplicating again here means a stale cache or
  // malformed response can never produce two rows with the same React key in
  // the flat switcher.
  const households = useMemo(() => {
    const byId = new Map<string, MyHousehold>();
    for (const household of householdsQuery.data ?? []) {
      if (!byId.has(household.id)) byId.set(household.id, household);
    }
    return [...byId.values()];
  }, [householdsQuery.data]);

  // Restore the remembered household once.
  useEffect(() => {
    let cancelled = false;
    AsyncStorage.getItem(STORAGE_KEY)
      .then((stored) => {
        if (!cancelled) {
          setActiveId(stored);
          setIsReady(true);
        }
      })
      .catch(() => {
        if (!cancelled) setIsReady(true);
      });
    return () => {
      cancelled = true;
    };
  }, []);


  const select = useCallback(async (householdId: string) => {
    setActiveId(householdId);
    try {
      await AsyncStorage.setItem(STORAGE_KEY, householdId);
    } catch {
      /* preference only — safe to lose */
    }
  }, []);

  const reload = useCallback(async () => {
    await householdsQuery.refetch();
  }, [householdsQuery]);

  // If the remembered household no longer exists (left/removed), fall back to
  // the first one — derived here instead of written back by an effect.
  const active = useMemo(() => {
    if (!isReady || households.length === 0) return null;
    const wanted =
      activeId && households.some((h) => h.id === activeId) ? activeId : households[0]!.id;
    return households.find((h) => h.id === wanted) ?? null;
  }, [isReady, households, activeId]);

  const value = useMemo<ActiveHouseholdContextValue>(
    () => ({
      households,
      active,
      activeId: active?.id ?? null,
      isLoading: !isReady || householdsQuery.isLoading,
      select,
      reload,
      needsHousehold: isReady && !householdsQuery.isLoading && households.length === 0,
    }),
    [households, active, isReady, householdsQuery.isLoading, select, reload],
  );

  return (
    <ActiveHouseholdContext.Provider value={value}>{children}</ActiveHouseholdContext.Provider>
  );
}

export function useActiveHousehold(): ActiveHouseholdContextValue {
  const ctx = useContext(ActiveHouseholdContext);
  if (!ctx) throw new Error('useActiveHousehold must be used inside <ActiveHouseholdProvider>');
  return ctx;
}
