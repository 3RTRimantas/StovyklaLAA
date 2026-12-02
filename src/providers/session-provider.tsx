import { createContext, useContext, useEffect, useMemo, useState } from 'react';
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

const SessionContext = createContext<SessionState>({
  session: null,
  camp: null,
  role: null,
  loading: true,
});

export function SessionProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<SessionState>({
    session: null,
    camp: null,
    role: null,
    loading: true,
  });

  useEffect(() => {
    let active = true;

    const loadMembership = async (session: Session | null) => {
      if (!session) {
        if (active) {
          setState({ session: null, camp: null, role: null, loading: false });
        }
        return;
      }

      const { data, error } = await supabase
        .from('camp_members')
        .select('role, camp:camps!inner(id, name, starts_on, ends_on, invite_code, created_by)')
        .eq('user_id', session.user.id)
        .maybeSingle();

      if (!active) {
        return;
      }

      if (error || !data || !data.camp) {
        setState({ session, camp: null, role: null, loading: false });
        return;
      }

      const camp = Array.isArray(data.camp) ? data.camp[0] : data.camp;
      setState({ session, camp, role: data.role, loading: false });
    };

    supabase.auth
      .getSession()
      .then(({ data }) => loadMembership(data.session));

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((_event, session) => {
      loadMembership(session);
    });

    return () => {
      active = false;
      subscription.unsubscribe();
    };
  }, []);

  const value = useMemo(() => state, [state]);

  return <SessionContext.Provider value={value}>{children}</SessionContext.Provider>;
}

export function useSession(): SessionState {
  return useContext(SessionContext);
}
