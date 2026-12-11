import * as Linking from 'expo-linking';
import { Platform } from 'react-native';

import { supabase } from './supabase';

export function getAuthRedirectUrl(): string {
  if (Platform.OS === 'web' && typeof window !== 'undefined') {
    return new URL('/auth/callback', window.location.origin).href;
  }
  return Linking.createURL('auth/callback');
}

export function canUseExpoGoOAuthRedirect(url: string): boolean {
  const { hostname } = new URL(url);
  const isLiteralIp = /^[0-9.]+$/.test(hostname) || hostname.startsWith('[');
  return !isLiteralIp || hostname.startsWith('127.') || hostname === '[::1]';
}

let lastExchange: {
  code: string;
  request: ReturnType<typeof supabase.auth.exchangeCodeForSession>;
} | undefined;

export async function completeAuthRedirect(
  code?: string | null,
  callbackError?: string | null,
) {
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

  const { data, error } = await lastExchange.request;
  if (error) {
    throw error;
  }

  // Supabase marks the verifier as recovery only when it was created by resetPasswordForEmail.
  return 'redirectType' in data && data.redirectType === 'recovery' ? data.user?.id : null;
}

export function forgetAuthRedirect(code: string) {
  if (lastExchange?.code === code) {
    lastExchange = undefined;
  }
}
