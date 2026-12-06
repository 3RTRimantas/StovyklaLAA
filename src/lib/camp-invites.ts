import AsyncStorage from '@react-native-async-storage/async-storage';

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
