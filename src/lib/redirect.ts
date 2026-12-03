import Constants from 'expo-constants';
import { getBundleOrigin } from 'expo/internal/bundle-origin';
import * as Linking from 'expo-linking';

export function getAuthRedirectUrl(): string {
  try {
    const origin = getBundleOrigin();
    const host = origin ? new URL(origin).host : '';
    if (host) {
      return `exp://${host}/--/auth/callback`;
    }
  } catch {
    return Linking.createURL('/auth/callback');
  }
  if (Constants.expoConfig?.hostUri) {
    return `exp://${Constants.expoConfig.hostUri}/--/auth/callback`;
  }
  return Linking.createURL('/auth/callback');
}
