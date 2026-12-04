import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import type { Session } from '@supabase/supabase-js';

import { supabase } from '@/lib/supabase';
import type { Camp, CampRole } from '@/lib/types';

interface SessionState {
  session: Session | null;
  camp: Camp | null;
  role: CampRole | null;
  loading: boolean;
}

interface SessionContextValue extends SessionState {
  refreshMembership: () => Promise<Camp | null>;
}

const initialState: SessionState = {
  session: null,
  camp: null,
  role: null,
  loading: true,
};

const SessionContext = createContext<SessionContextValue | null>(null);

export function SessionProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState(initialState);
  const membershipRequest = useRef<{ session: Session | null; version: number }>({
    session: null,
    version: 0,
  });

  const loadMembership = useCallback(async (session: Session | null) => {
    const request = membershipRequest.current;
    const version = ++request.version;
    if (!session) {
      setState({ ...initialState, loading: false });
      return { camp: null, error: null };
    }

    const { data, error } = await supabase
      .from('camp_members')
      .select('role, camp:camps!inner(id, name, starts_on, ends_on, invite_code, created_by)')
      .eq('user_id', session.user.id)
      .maybeSingle();

    const relatedCamp = data?.camp;
    const camp = (Array.isArray(relatedCamp) ? relatedCamp[0] : relatedCamp) ?? null;
    if (version === request.version) {
      setState({ session, camp, role: camp ? data?.role ?? null : null, loading: false });
    }
    return { camp, error };
  }, []);

  const refreshMembership = useCallback(async () => {
    const { camp, error } = await loadMembership(membershipRequest.current.session);
    if (error) {
      throw error;
    }
    return camp;
  }, [loadMembership]);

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

  const value = useMemo(() => ({ ...state, refreshMembership }), [state, refreshMembership]);
  return <SessionContext.Provider value={value}>{children}</SessionContext.Provider>;
}

export function useSession(): SessionContextValue {
  const value = useContext(SessionContext);
  if (!value) {
    throw new Error('useSession must be used within SessionProvider');
  }
  return value;
}
