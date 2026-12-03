import * as Linking from 'expo-linking';

import { supabase } from './supabase';

export function getAuthRedirectUrl(): string {
  return Linking.createURL('auth/callback');
}

let lastExchange: {
  code: string;
  request: ReturnType<typeof supabase.auth.exchangeCodeForSession>;
} | undefined;

export async function completeAuthRedirect(code?: string | null, callbackError?: string | null) {
  if (callbackError) {
    throw new Error(callbackError);
  }
  if (!code) {
    throw new Error('Prisijungimo nuorodoje nėra patvirtinimo kodo. Pradėkite iš naujo.');
  }

  // The browser session and Expo Router can both receive the same one-time code.
  if (lastExchange?.code !== code) {
    lastExchange = { code, request: supabase.auth.exchangeCodeForSession(code) };
  }

  const { error } = await lastExchange.request;
  if (error) {
    throw error;
  }
}
