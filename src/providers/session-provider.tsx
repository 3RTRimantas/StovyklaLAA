import AsyncStorage from '@react-native-async-storage/async-storage';
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import type { Session } from '@supabase/supabase-js';
import { AppState, Platform } from 'react-native';

import { canUsePushReminders, readPushReminders } from '@/lib/push-reminders';
import { supabase } from '@/lib/supabase';
import type { Camp, CampRole } from '@/lib/types';

interface Membership {
  camp: Camp;
  role: CampRole;
}

interface SessionState {
  session: Session | null;
  camp: Camp | null;
  memberships: Membership[];
  role: CampRole | null;
  canCreateCamp: boolean;
  loading: boolean;
  membershipError: string | null;
}

interface SessionContextValue extends SessionState {
  selectCamp: (id: string) => void;
  discardCamp: (id: string) => void;
  refreshMembership: (preferredCampId?: string) => Promise<Camp | null>;
}

const initialState: SessionState = {
  session: null,
  camp: null,
  memberships: [],
  role: null,
  canCreateCamp: false,
  loading: true,
  membershipError: null,
};

const SessionContext = createContext<SessionContextValue | null>(null);

function selectedCampKey(userId: string) {
  return `stovyklalaa.selected-camp.${userId}`;
}

export function SessionProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState(initialState);
  const membershipRequest = useRef<{ session: Session | null; version: number }>({
    session: null,
    version: 0,
  });

  const activeCamp = useRef<{ userId: string; campId: string } | null>(null);

  const loadMembership = useCallback(async (session: Session | null, preferredCampId?: string) => {
    const request = membershipRequest.current;
    const version = ++request.version;
    if (!session) {
      activeCamp.current = null;
      setState({ ...initialState, loading: false });
      return { camp: null, error: null };
    }

    const userId = session.user.id;
    const [{ data, error }, creation] = await Promise.all([
      supabase.from('camp_members')
        .select('role, camp:camps!inner(id, name, starts_on, ends_on, created_by, participant_limit)')
        .eq('user_id', userId)
        .order('joined_at')
        .order('camp_id'),
      supabase.rpc('can_create_camp'),
    ]);

    if (error) {
      if (version === request.version) {
        setState((current) => ({
          ...(current.session?.user.id === userId ? current : initialState),
          session,
          loading: false,
          membershipError: 'Nepavyko įkelti renginių. Bandykite dar kartą.',
        }));
      }
      return { camp: null, error };
    }

    const memberships: Membership[] = [];
    for (const row of data ?? []) {
      const camp = (Array.isArray(row.camp) ? row.camp[0] : row.camp) ?? null;
      if (camp && (row.role === 'participant' || row.role === 'organizer')) {
        memberships.push({ camp, role: row.role });
      }
    }
    const storedId = activeCamp.current?.userId === userId
      ? activeCamp.current.campId
      : await AsyncStorage.getItem(selectedCampKey(userId)).catch(() => null);
    if (version !== request.version) return { camp: null, error: null };
    const selected = memberships.find(({ camp }) => camp.id === (preferredCampId ?? storedId))
      ?? memberships[0];
    if (selected) {
      activeCamp.current = { userId, campId: selected.camp.id };
      void AsyncStorage.setItem(selectedCampKey(userId), selected.camp.id).catch(() => {});
    }
    const canCreateCamp = creation.data === true || memberships.some(({ role }) => role === 'organizer');
    setState({
      session,
      memberships,
      camp: selected?.camp ?? null,
      role: selected?.role ?? null,
      canCreateCamp,
      loading: false,
      membershipError: creation.error && !canCreateCamp ? 'Nepavyko patikrinti teisės kurti renginį.' : null,
    });
    return { camp: selected?.camp ?? null, error: null };
  }, []);

  const selectCamp = useCallback((id: string) => {
    const selected = state.memberships.find(({ camp }) => camp.id === id);
    const userId = state.session?.user.id;
    if (!selected || !userId || membershipRequest.current.session?.user.id !== userId) return;
    activeCamp.current = { userId, campId: id };
    setState((current) => ({ ...current, ...selected }));
    void AsyncStorage.setItem(selectedCampKey(userId), id).catch(() => {});
  }, [state.memberships, state.session]);

  const refreshMembership = useCallback(async (preferredCampId?: string) => {
    const { camp, error } = await loadMembership(membershipRequest.current.session, preferredCampId);
    if (error) {
      throw error;
    }
    return camp;
  }, [loadMembership]);

  const discardCamp = useCallback((id: string) => {
    const request = membershipRequest.current;
    const userId = state.session?.user.id;
    if (!userId || request.session?.user.id !== userId) return;
    request.version++;
    if (activeCamp.current?.campId === id) {
      activeCamp.current = null;
      void AsyncStorage.removeItem(selectedCampKey(userId)).catch(() => {});
    }
    setState(current => {
      if (current.session?.user.id !== userId) return current;
      const memberships = current.memberships.filter(({ camp }) => camp.id !== id);
      if (current.camp?.id !== id) return { ...current, memberships };
      return {
        ...current, memberships, camp: memberships[0]?.camp ?? null, role: memberships[0]?.role ?? null,
      };
    });
  }, [state.session?.user.id]);

  useEffect(() => {
    const refresh = () => {
      if (membershipRequest.current.session) void refreshMembership().catch(() => {});
    };
    if (Platform.OS === 'web') {
      window.addEventListener('focus', refresh);
      return () => window.removeEventListener('focus', refresh);
    }

    const subscription = AppState.addEventListener('change', (status) => {
      if (status === 'active') refresh();
    });
    return () => subscription.remove();
  }, [refreshMembership]);

  const userId = state.session?.user.id;
  useEffect(() => {
    if (userId && canUsePushReminders) {
      void readPushReminders(userId).catch(() => {});
    }
  }, [userId]);

  useEffect(() => {
    const request = membershipRequest.current;
    let pending: ReturnType<typeof setTimeout> | undefined;
    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((_event, session) => {
      request.session = session;
      request.version++;
      clearTimeout(pending);
      // Start the database query after the Supabase auth callback returns.
      pending = setTimeout(() => void loadMembership(session), 0);
    });

    return () => {
      clearTimeout(pending);
      request.session = null;
      request.version++;
      subscription.unsubscribe();
    };
  }, [loadMembership]);

  const value = useMemo(() => ({
    ...state,
    selectCamp,
    discardCamp,
    refreshMembership,
  }), [state, selectCamp, discardCamp, refreshMembership]);
  return <SessionContext.Provider value={value}>{children}</SessionContext.Provider>;
}

export function useSession(): SessionContextValue {
  const value = useContext(SessionContext);
  if (!value) {
    throw new Error('useSession must be used within SessionProvider');
  }
  return value;
}
