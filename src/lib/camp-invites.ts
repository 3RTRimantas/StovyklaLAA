import { FunctionsHttpError } from '@supabase/supabase-js';
import AsyncStorage from '@react-native-async-storage/async-storage';

import { supabase } from './supabase';
import type { CampRole } from './types';

export type InviteDelivery = { email: string; status: 'sent' | 'already_sent' | 'failed'; message?: string };

const pendingInviteKey = 'stovyklalaa.pending-invite';

export function inviteToken(value: string | undefined) {
  const input = value?.trim();
  if (!input) return null;
  if (/^[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{6}$/i.test(input)) return input;
  return /^[a-f0-9]{32}$/i.test(input) ? input.toLowerCase() : null;
}

export const readPendingInvite = () => AsyncStorage.getItem(pendingInviteKey).catch(() => null);
export const keepPendingInvite = (token: string) => AsyncStorage.setItem(pendingInviteKey, token);
export const clearPendingInvite = () => AsyncStorage.removeItem(pendingInviteKey);

export async function sendCampInvitations(campId: string, emails: string[], role: CampRole = 'participant') {
  const { data, error } = await supabase.functions.invoke<{ deliveries: InviteDelivery[] }>('send-event-invites', {
    body: { campId, emails, role },
  });
  if (error instanceof FunctionsHttpError) {
    const detail = await error.context.json().catch(() => null);
    if (typeof detail?.message === 'string') throw new Error(detail.message);
  }
  if (error || !Array.isArray(data?.deliveries)) throw new Error('Nepavyko išsiųsti pakvietimo. Bandykite dar kartą.');
  return data.deliveries;
}
