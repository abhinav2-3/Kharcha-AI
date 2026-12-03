'use client';
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import type {
  CategoryBudget,
  Entry,
  Filter,
  GoogleAuthResponse,
  Settings,
  Source,
  Toast,
  UserProfile,
} from './types';
import type { AnyCategory } from './constants';
import * as api from './api';
import { monthOf, rupees, todayIST, uid } from './format';
import { CATEGORY_META, MODE_META } from './meta';
import {
  getAllLocalEntries,
  saveLocalEntry,
  saveLocalEntries,
  markEntrySynced,
  deleteLocalEntry,
  clearUserLocalEntries,
} from './idb';
import { parseLocalExpense } from './parser/local';
import { initSyncListeners, flushSyncQueue } from './sync';

const DEFAULT_SETTINGS: Settings = {
  lang: 'hi-IN',
  autoSend: false,
  theme: 'system',
};

interface Store {
  entries: Entry[];
  sorted: Entry[];
  loaded: boolean;
  online: boolean;
  month: string;
  setMonth: (m: string) => void;
  serverStats: any | null;
  refreshStats: () => Promise<void>;
  add: (text: string, source: Source, alternatives?: string[]) => void;
  retry: (id: string) => void;
  update: (id: string, patch: Partial<Entry>) => void;
  remove: (id: string) => void;
  editingId: string | null;
  setEditingId: (id: string | null) => void;
  draft: string;
  setDraft: (t: string) => void;
  filter: Filter;
  setFilter: (f: Filter) => void;
  toasts: Toast[];
  toast: (t: Omit<Toast, 'id'>) => void;
  dismissToast: (id: string) => void;
  settings: Settings;
  setSettings: (p: Partial<Settings>) => void;
  clearAll: () => void;
  reload: () => void;
  user: UserProfile | null;
  loadingUser: boolean;
  refreshUser: () => Promise<UserProfile | null>;
  loginGoogle: (credential: string) => Promise<GoogleAuthResponse>;
  logout: () => Promise<void>;
  nudgeActive: boolean;
  dismissNudge: () => void;
  budgets: CategoryBudget[];
  updateBudget: (category: string, limitPaise: number) => Promise<void>;
  updateBudgetsBulk: (items: CategoryBudget[]) => Promise<void>;
  pendingConfirmation: api.ConfirmationCandidate[] | null;
  setPendingConfirmation: (c: api.ConfirmationCandidate[] | null) => void;
  confirmAndSaveEntries: (items: api.BulkEntryPayload[]) => Promise<void>;
  toggleSettle: (clientId: string) => void;
  smsSheetOpen: boolean;
  setSmsSheetOpen: (open: boolean) => void;
}

const Ctx = createContext<Store | null>(null);

export const useStore = () => {
  const s = useContext(Ctx);
  if (!s) throw new Error('useStore must be used inside StoreProvider');
  return s;
};

export function StoreProvider({ children }: { children: ReactNode }) {
  const [entries, setEntries] = useState<Entry[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [month, setMonth] = useState(() => monthOf(todayIST()));
  const [serverStats, setServerStats] = useState<any | null>(null);
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [navOnline, setNavOnline] = useState(true);
  const [draft, setDraft] = useState('');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [filter, setFilter] = useState<Filter>({ kind: 'all' });
  const [settings, setSettingsState] = useState<Settings>(DEFAULT_SETTINGS);
  const [user, setUser] = useState<UserProfile | null>(null);
  const [loadingUser, setLoadingUser] = useState(true);
  const [nudgeActive, setNudgeActive] = useState(false);
  const [pendingConfirmation, setPendingConfirmation] = useState<
    api.ConfirmationCandidate[] | null
  >(null);
  const [smsSheetOpen, setSmsSheetOpen] = useState(false);
  const [budgets, setBudgets] = useState<CategoryBudget[]>(() => {
    if (typeof window === 'undefined') return [];
    try {
      const saved = localStorage.getItem('kharcha.budgets');
      return saved ? JSON.parse(saved) : [];
    } catch {
      return [];
    }
  });

  const budgetsRef = useRef(budgets);
  budgetsRef.current = budgets;

  /* ---------- Category Budgets Sync & Mutation ---------- */
  const refreshBudgets = useCallback(async () => {
    try {
      const serverBudgets = await api.listBudgets();
      if (serverBudgets && Array.isArray(serverBudgets)) {
        setBudgets(serverBudgets);
        try {
          localStorage.setItem('kharcha.budgets', JSON.stringify(serverBudgets));
        } catch {}
      }
    } catch (err) {
      console.warn('refreshBudgets error:', err);
    }
  }, []);

  useEffect(() => {
    refreshBudgets();
  }, [refreshBudgets, user?.userId]);

  const updateBudget = useCallback(async (category: string, limitPaise: number) => {
    const updated =
      limitPaise <= 0
        ? budgetsRef.current.filter((b) => b.category !== category)
        : [
            ...budgetsRef.current.filter((b) => b.category !== category),
            { category, limitPaise },
          ];

    setBudgets(updated);
    try {
      localStorage.setItem('kharcha.budgets', JSON.stringify(updated));
    } catch {}

    try {
      await api.updateBudgets([{ category, limitPaise }]);
    } catch (err) {
      console.warn('updateBudget sync failed, kept in localStorage:', err);
    }
  }, []);

  const updateBudgetsBulk = useCallback(async (items: CategoryBudget[]) => {
    const map = new Map(budgetsRef.current.map((b) => [b.category, b.limitPaise]));
    for (const item of items) {
      if (item.limitPaise <= 0) {
        map.delete(item.category);
      } else {
        map.set(item.category, item.limitPaise);
      }
    }
    const updated: CategoryBudget[] = Array.from(map.entries()).map(([category, limitPaise]) => ({
      category,
      limitPaise,
    }));

    setBudgets(updated);
    try {
      localStorage.setItem('kharcha.budgets', JSON.stringify(updated));
    } catch {}

    try {
      await api.updateBudgets(items);
    } catch (err) {
      console.warn('updateBudgetsBulk sync failed, kept in localStorage:', err);
    }
  }, []);

  const entriesRef = useRef(entries);
  entriesRef.current = entries;
  const userRef = useRef<UserProfile | null>(null);
  userRef.current = user;
  const retryRef = useRef<(id: string) => void>(() => {});

  /* ---------- User Profile Loading & Sync ---------- */
  const refreshUser = useCallback(async () => {
    try {
      const u = await api.fetchMe();
      setUser(u);
      return u;
    } catch (err) {
      console.warn('refreshUser error:', err);
      return null;
    } finally {
      setLoadingUser(false);
    }
  }, []);

  useEffect(() => {
    refreshUser();
  }, [refreshUser]);

  // Synchronize initial daily nudge visibility on client
  useEffect(() => {
    try {
      const today = todayIST();
      const lastTriggered = localStorage.getItem('kharcha.nudge.triggered_date');
      const lastDismissed = localStorage.getItem('kharcha.nudge.dismissed_date');

      if (lastTriggered === today && lastDismissed !== today && user?.isGuest !== false) {
        setNudgeActive(true);
      } else {
        setNudgeActive(false);
      }
    } catch {}
  }, [user]);

  const dismissNudge = useCallback(() => {
    try {
      const today = todayIST();
      localStorage.setItem('kharcha.nudge.dismissed_date', today);
    } catch {}
    setNudgeActive(false);
  }, []);

  /* ---------- Toast helper ---------- */
  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const toast = useCallback((t: Omit<Toast, 'id'>) => {
    const id = uid();
    setToasts((prev) => [...prev.slice(-1), { ...t, id }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((x) => x.id !== id));
    }, t.action ? 6500 : 4200);
  }, []);

  /* ---------- Instant Offline Hydration from IndexedDB (<10ms) ---------- */
  useEffect(() => {
    const currentUserId = user?.userId || 'guest';
    getAllLocalEntries(currentUserId).then((locals) => {
      if (locals && locals.length > 0) {
        setEntries((prev) => {
          if (prev.length > 0) {
            const serverIds = new Set(prev.map((s) => s.clientId));
            const newLocals = locals.filter((l) => !serverIds.has(l.clientId));
            return [...prev, ...newLocals];
          }
          return locals;
        });
        setLoaded(true);
      }
    });
  }, [user?.userId]);

  /* ---------- Initial load from Real Backend ---------- */
  const reload = useCallback(() => {
    const currentUserId = userRef.current?.userId || 'guest';
    api
      .listEntries()
      .then((serverEntries) => {
        setEntries((prev) => {
          const pendingLocals = prev.filter((p) => p.sync === 'pending');
          const serverClientIds = new Set(serverEntries.map((s) => s.clientId));
          const stillPending = pendingLocals.filter((p) => !serverClientIds.has(p.clientId));
          return [...stillPending, ...serverEntries];
        });
        setLoaded(true);
        saveLocalEntries(serverEntries, currentUserId);
      })
      .catch((err) => {
        console.warn('Initial load entries failed:', err);
        setLoaded(true);
      });
  }, []);

  useEffect(() => {
    reload();
  }, [reload]);

  /* ---------- Reconciled Stats from Server ---------- */
  const refreshStats = useCallback(async () => {
    try {
      const stats = await api.getStats({ month });
      if (stats) setServerStats(stats);
    } catch (err) {
      console.warn('refreshStats error:', err);
    }
  }, [month]);

  useEffect(() => {
    refreshStats();
  }, [refreshStats, entries]);

  /* ---------- Background Sync Manager Listener ---------- */
  useEffect(() => {
    const currentUserId = user?.userId || 'guest';
    const cleanup = initSyncListeners(currentUserId, (syncedEntry) => {
      setEntries((prev) =>
        prev.map((x) =>
          x.clientId === syncedEntry.clientId
            ? { ...syncedEntry, sync: 'synced', fresh: false }
            : x
        )
      );
      refreshStats();
    });
    return cleanup;
  }, [user?.userId, refreshStats]);

  /* ---------- Settings persistence ---------- */
  useEffect(() => {
    try {
      const raw = localStorage.getItem('kharcha.settings');
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed.lang !== 'hi-IN' && parsed.lang !== 'en-IN') {
          parsed.lang = 'hi-IN';
        }
        setSettingsState({ ...DEFAULT_SETTINGS, ...parsed });
      }
    } catch {}
  }, []);

  useEffect(() => {
    const el = document.documentElement;
    if (settings.theme === 'system') {
      el.removeAttribute('data-theme');
    } else {
      el.setAttribute('data-theme', settings.theme);
    }
  }, [settings.theme]);

  const setSettings = useCallback((p: Partial<Settings>) => {
    setSettingsState((prev) => {
      const next = { ...prev, ...p };
      try {
        localStorage.setItem('kharcha.settings', JSON.stringify(next));
      } catch {}
      return next;
    });
  }, []);

  /* ---------- Sending an entry (Optimistic Mutation) ---------- */
  const send = useCallback(
    async (e: Entry, alternatives?: string[]) => {
      setEntries((prev) =>
        prev.map((x) =>
          x.clientId === e.clientId
            ? { ...x, sync: 'pending', errorKind: undefined, errorMessage: undefined }
            : x
        )
      );

      try {
        const res = await api.createEntries({
          clientId: e.clientId,
          rawText: e.rawText,
          source: e.source,
          alternatives,
        });

        // Non-transaction entered (e.g. "hello", "good morning")
        if (!res.length) {
          setEntries((prev) => prev.filter((x) => x.clientId !== e.clientId));
          toast({
            kind: 'info',
            message: 'No expense detected. Try typing "500 for coffee with cash".',
          });
          return;
        }

        const ids = res.map((r) => r.clientId);
        const currentUserId = userRef.current?.userId || 'guest';
        res.forEach((r) => markEntrySynced(r.clientId, r, currentUserId));

        setEntries((prev) => {
          const idx = prev.findIndex((x) => x.clientId === e.clientId);
          if (idx < 0) return prev;
          const next = [...prev];
          next.splice(
            idx,
            1,
            ...res.map((r) => ({ ...r, sync: 'synced' as const, fresh: true }))
          );
          return next;
        });

        // Clear highlight
        setTimeout(() => {
          setEntries((prev) =>
            prev.map((x) => (ids.includes(x.clientId) ? { ...x, fresh: false } : x))
          );
        }, 1600);

        const total = res.reduce((s, r) => s + (r.amount ?? 0), 0);
        const catLabel =
          res.length === 1 ? CATEGORY_META[res[0].category]?.label || 'Expense' : `${res.length} entries`;
        const modeLabel =
          res.length === 1 && res[0].mode
            ? ` • ${MODE_META[res[0].mode]?.label || res[0].mode.toUpperCase()}`
            : '';

        toast({
          kind: 'success',
          message: `Added ${rupees(total)} • ${catLabel}${modeLabel}`,
          action: {
            label: 'Edit',
            run: () => {
              setEditingId(ids[0]);
            },
          },
        });

        // Check category budget threshold crossings (Smart Nudges)
        for (const entryItem of res) {
          if (entryItem.type !== 'expense' || !entryItem.amount) continue;
          const b = budgetsRef.current.find((x) => x.category === entryItem.category);
          if (!b || b.limitPaise <= 0) continue;

          const monthStr = (entryItem.spentOn || todayIST()).slice(0, 7);
          const existingCategoryEntries = entriesRef.current.filter(
            (x) =>
              x.clientId !== entryItem.clientId &&
              (x.spentOn || '').startsWith(monthStr) &&
              x.type === 'expense' &&
              x.category === entryItem.category &&
              x.amount != null
          );

          const prevCategorySpent = existingCategoryEntries.reduce(
            (sum, x) => sum + (x.amount || 0),
            0
          );
          const newCategorySpent = prevCategorySpent + entryItem.amount;

          const prevRatio = prevCategorySpent / b.limitPaise;
          const newRatio = newCategorySpent / b.limitPaise;

          const storageKey = `kharcha.nudges.${monthStr}.${entryItem.category}`;
          let fired: string[] = [];
          try {
            fired = JSON.parse(localStorage.getItem(storageKey) || '[]');
          } catch {}

          const catName =
            CATEGORY_META[entryItem.category as AnyCategory]?.label || entryItem.category;
          const spentDisp = rupees(newCategorySpent);
          const limitDisp = rupees(b.limitPaise);

          let nudgeMsg: string | null = null;
          let crossedLevel: string | null = null;

          if (prevRatio < 1.0 && newRatio >= 1.0 && !fired.includes('100')) {
            crossedLevel = '100';
            nudgeMsg = `🛑 ${catName} budget exceeded! (${Math.round(newRatio * 100)}% spent • ${spentDisp} / ${limitDisp})`;
          } else if (prevRatio < 0.9 && newRatio >= 0.9 && !fired.includes('90')) {
            crossedLevel = '90';
            const remaining = rupees(Math.max(0, b.limitPaise - newCategorySpent));
            nudgeMsg = `🚨 ${catName} budget at 90%! ${remaining} remaining (${spentDisp} / ${limitDisp})`;
          } else if (prevRatio < 0.7 && newRatio >= 0.7 && !fired.includes('70')) {
            crossedLevel = '70';
            nudgeMsg = `⚠️ ${catName} budget reached 70% (${spentDisp} / ${limitDisp})`;
          }

          if (nudgeMsg && crossedLevel) {
            fired.push(crossedLevel);
            try {
              localStorage.setItem(storageKey, JSON.stringify(fired));
            } catch {}

            setTimeout(() => {
              toast({
                kind: 'warn',
                message: nudgeMsg!,
              });
            }, 400);
          }
        }

        // Trigger daily nudge: on reaching 3+ entries, and then only on the 1st successful entry of each subsequent day
        const isGuest = userRef.current ? userRef.current.isGuest : true;
        const currentTotal = entriesRef.current.length + (res.length > 0 ? 1 : 0);
        if (isGuest && currentTotal >= 3) {
          try {
            const today = todayIST();
            const lastTriggered = localStorage.getItem('kharcha.nudge.triggered_date');
            if (lastTriggered !== today) {
              localStorage.setItem('kharcha.nudge.triggered_date', today);
              localStorage.removeItem('kharcha.nudge.dismissed_date');
              setNudgeActive(true);
            }
          } catch {}
        }
      } catch (err: any) {
        // Handle confirmation gate for lend/borrow or ambiguous entries
        if (err instanceof api.ApiNeedsConfirmationError) {
          setEntries((prev) => prev.filter((x) => x.clientId !== e.clientId));
          deleteLocalEntry(e.clientId);
          setPendingConfirmation(err.candidates);
          return;
        }

        // Handle 422 MISSING_AMOUNT
        if (err instanceof api.ApiMissingAmountError) {
          // Keep a temporary entry so user can see it and edit
          const tempFailedEntry: Entry = {
            clientId: e.clientId,
            rawText: e.rawText,
            source: e.source,
            amount: null,
            type: err.extracted?.type || 'expense',
            category: err.extracted?.category || 'other',
            categoryHint: err.extracted?.categoryHint || null,
            mode: err.extracted?.mode || 'cash',
            note: err.extracted?.note || null,
            spentAt: err.extracted?.spentAt || new Date().toISOString(),
            spentOn: err.extracted?.spentOn || todayIST(),
            parseStatus: 'failed',
            createdAt: new Date().toISOString(),
            sync: 'synced',
          };

          setEntries((prev) =>
            prev.map((x) => (x.clientId === e.clientId ? tempFailedEntry : x))
          );

          // Auto-open EntrySheet pre-filled with extracted details
          setEditingId(e.clientId);

          toast({
            kind: 'warn',
            message: 'Amount was not specified. Please enter the amount.',
          });
          return;
        }

        if (err?.kind === 'ratelimit') {
          toast({
            kind: 'warn',
            message: err?.message || 'Rate limit reached. Please wait a moment.',
            action: {
              label: 'Add manually',
              run: () => setEditingId(e.clientId),
            },
          });
          return;
        }

        if (err?.kind === 'validation') {
          setEntries((prev) => prev.filter((x) => x.clientId !== e.clientId));
          toast({
            kind: 'warn',
            message: err?.message || 'Please enter a valid expense description.',
          });
          return;
        }

        const isNetwork = err?.kind === 'network' || !navigator.onLine;
        const msg = isNetwork
          ? 'Offline / Waiting for network'
          : err?.kind === 'ratelimit'
          ? 'Too many entries'
          : 'Server error';

        setEntries((prev) =>
          prev.map((x) =>
            x.clientId === e.clientId
              ? { ...x, sync: 'error', errorKind: err?.kind || 'server', errorMessage: msg }
              : x
          )
        );

        toast({
          kind: 'error',
          message: isNetwork
            ? 'Cannot reach the server. Your entry is saved locally and will send once reconnected.'
            : err?.message || 'Failed to save entry. Please try again.',
          action: { label: 'Retry', run: () => retryRef.current(e.clientId) },
        });
      }
    },
    [toast]
  );

  const add = useCallback(
    async (rawText: string, source: Source, alternatives?: string[]) => {
      const now = new Date().toISOString();
      const currentUserId = userRef.current?.userId || 'guest';

      // 1. Fast local parse in 0ms (gives instant amount, category, mode even offline)
      const local = parseLocalExpense(rawText);

      const entry: Entry = {
        clientId: uid(),
        rawText,
        source,
        amount: local.amount ?? null,
        type: local.type || 'expense',
        category: local.category || 'other',
        mode: local.mode || 'cash',
        spentAt: now,
        spentOn: local.spentOn || todayIST(),
        parseStatus: local.parseStatus || 'ok',
        createdAt: now,
        sync: 'pending',
        fresh: true,
      };

      // 2. Save locally in IndexedDB (<5ms)
      await saveLocalEntry(entry, currentUserId);

      // 3. Immediately display in UI
      setEntries((prev) => [entry, ...prev]);

      // 4. Highlight briefly
      setTimeout(() => {
        setEntries((prev) =>
          prev.map((x) => (x.clientId === entry.clientId ? { ...x, fresh: false } : x))
        );
      }, 1600);

      // 5. If device is currently offline, show saved offline confirmation
      if (typeof navigator !== 'undefined' && !navigator.onLine) {
        const amountDisp = entry.amount ? rupees(entry.amount) : '';
        const catLabel = CATEGORY_META[entry.category]?.label || 'Expense';
        toast({
          kind: 'info',
          message: `Saved offline • ${amountDisp} ${catLabel} (Will sync when connected)`,
        });
        return;
      }

      // 6. If online, send to server
      send(entry, alternatives);
    },
    [send, toast]
  );

  const retry = useCallback(
    (id: string) => {
      const e = entriesRef.current.find((x) => x.clientId === id);
      if (e) send(e);
    },
    [send]
  );
  retryRef.current = retry;

  /* ---------- Auto-retry when network is restored ---------- */
  useEffect(() => {
    setNavOnline(navigator.onLine);
    const handleOnline = () => {
      setNavOnline(true);
      entriesRef.current
        .filter((e) => e.sync === 'error' && e.errorKind === 'network')
        .forEach((e) => send(e));
    };
    const handleOffline = () => setNavOnline(false);

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, [send]);

  /* ---------- Edit & Delete ---------- */
  const update = useCallback((id: string, patch: Partial<Entry>) => {
    let targetMongoId: string | undefined;
    let existingEntry: Entry | undefined;

    setEntries((prev) =>
      prev.map((e) => {
        if (e.clientId === id) {
          targetMongoId = e._id;
          existingEntry = e;
          return { ...e, ...patch, parseStatus: 'manual', sync: 'synced' };
        }
        return e;
      })
    );

    const fullPatch = {
      ...patch,
      rawText: patch.rawText || existingEntry?.rawText,
      source: patch.source || existingEntry?.source,
    };

    api.updateEntry(targetMongoId || id, fullPatch).then((updated) => {
      if (updated?._id) {
        setEntries((prev) =>
          prev.map((e) => (e.clientId === id ? { ...e, _id: updated._id, sync: 'synced' } : e))
        );
      }
    });
  }, []);

  const remove = useCallback(
    (id: string) => {
      const e = entriesRef.current.find((x) => x.clientId === id);
      if (!e) return;
      setEntries((prev) => prev.filter((x) => x.clientId !== id));
      deleteLocalEntry(id);
      api.deleteEntry(id, e._id);
      toast({
        kind: 'info',
        message: 'Entry deleted',
        action: {
          label: 'Undo',
          run: () => {
            const currentUserId = userRef.current?.userId || 'guest';
            setEntries((prev) => [...prev, e]);
            saveLocalEntry(e, currentUserId);
            api.restoreEntry(e.clientId, e._id);
          },
        },
      });
    },
    [toast]
  );

  const confirmAndSaveEntries = useCallback(
    async (items: api.BulkEntryPayload[]) => {
      if (items.length === 0) return;
      const saved = await api.bulkCreateEntries(items);
      const currentUserId = userRef.current?.userId || 'guest';
      const syncedItems = saved.map((r) => ({ ...r, sync: 'synced' as const, fresh: true }));

      await saveLocalEntries(syncedItems, currentUserId);
      setEntries((prev) => {
        const existingIds = new Set(prev.map((x) => x.clientId));
        const additions = syncedItems.filter((x) => !existingIds.has(x.clientId));
        return [...additions, ...prev];
      });

      const ids = syncedItems.map((r) => r.clientId);
      setTimeout(() => {
        setEntries((prev) =>
          prev.map((x) => (ids.includes(x.clientId) ? { ...x, fresh: false } : x))
        );
      }, 1600);

      const total = syncedItems.reduce((s, r) => s + (r.amount ?? 0), 0);
      toast({
        kind: 'success',
        message:
          syncedItems.length === 1
            ? `Saved ${rupees(total)} • ${
                syncedItems[0].personName ||
                CATEGORY_META[syncedItems[0].category]?.label ||
                'Entry'
              }`
            : `Imported ${syncedItems.length} entries (${rupees(total)})`,
      });
    },
    [toast]
  );

  const toggleSettle = useCallback(
    (clientId: string) => {
      const target = entriesRef.current.find((x) => x.clientId === clientId);
      if (!target) return;
      const nextSettled = !target.isSettled;
      const nextSettledAt = nextSettled ? new Date().toISOString() : null;
      update(clientId, { isSettled: nextSettled, settledAt: nextSettledAt });
      toast({
        kind: 'success',
        message: nextSettled
          ? `Marked settled with ${target.personName || 'person'}`
          : `Reopened with ${target.personName || 'person'}`,
      });
    },
    [toast, update]
  );

  const clearAll = useCallback(() => setEntries([]), []);

  const loginGoogle = useCallback(
    async (credential: string) => {
      const res = await api.loginWithGoogle(credential);
      setUser(res.user);
      setNudgeActive(false);
      try {
        localStorage.removeItem('kharcha.nudge.triggered_date');
        localStorage.removeItem('kharcha.nudge.dismissed_date');
      } catch {}
      reload();
      refreshStats();
      toast({
        kind: 'success',
        message:
          res.outcome === 'claimed'
            ? 'Account saved! Your expenses are safely backed up.'
            : res.mergedCount > 0
            ? `Signed in. ${res.mergedCount} entries merged to your account.`
            : 'Signed in successfully!',
      });
      return res;
    },
    [reload, refreshStats, toast]
  );

  const logout = useCallback(async () => {
    const currentUserId = userRef.current?.userId || 'guest';
    await api.logoutUser();
    await clearUserLocalEntries(currentUserId);
    setUser(null);
    setNudgeActive(false);
    reload();
    refreshUser();
    refreshStats();
    toast({ kind: 'info', message: 'Signed out.' });
  }, [reload, refreshUser, refreshStats, toast]);

  const sorted = useMemo(
    () => [...entries].sort((a, b) => (b.spentAt || '').localeCompare(a.spentAt || '')),
    [entries]
  );

  const value: Store = {
    entries,
    sorted,
    loaded,
    online: navOnline,
    month,
    setMonth,
    serverStats,
    refreshStats,
    add,
    retry,
    update,
    remove,
    editingId,
    setEditingId,
    draft,
    setDraft,
    filter,
    setFilter,
    toasts,
    toast,
    dismissToast,
    settings,
    setSettings,
    clearAll,
    reload,
    user,
    loadingUser,
    refreshUser,
    loginGoogle,
    logout,
    nudgeActive,
    dismissNudge,
    budgets,
    updateBudget,
    updateBudgetsBulk,
    pendingConfirmation,
    setPendingConfirmation,
    confirmAndSaveEntries,
    toggleSettle,
    smsSheetOpen,
    setSmsSheetOpen,
  };

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

