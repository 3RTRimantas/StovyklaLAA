import AsyncStorage from '@react-native-async-storage/async-storage';

const pendingInviteKey = 'stovyklalaa.pending-invite';

export function inviteToken(value: string | undefined) {
  return value && /^[a-f0-9]{32}$/i.test(value.trim()) ? value.trim().toLowerCase() : null;
}

export const readPendingInvite = () => AsyncStorage.getItem(pendingInviteKey).catch(() => null);
export const keepPendingInvite = (token: string) => AsyncStorage.setItem(pendingInviteKey, token);
export const clearPendingInvite = () => AsyncStorage.removeItem(pendingInviteKey);
