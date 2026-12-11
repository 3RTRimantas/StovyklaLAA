import AsyncStorage from '@react-native-async-storage/async-storage';
import { isRunningInExpoGo } from 'expo';
import Constants from 'expo-constants';
import { Platform } from 'react-native';

import { supabase } from './supabase';

const tokenKey = 'stovyklalaa.activity-reminders-token';

export const canUsePushReminders =
  Platform.OS === 'android' && !isRunningInExpoGo() &&
  Constants.expoConfig?.extra?.androidPushConfigured === true;

export async function readPushReminders() {
  const token = await AsyncStorage.getItem(tokenKey);
  if (!token) return false;

  const { data, error } = await supabase.rpc('push_reminders_enabled', { p_token: token });
  if (error) throw error;
  return data === true;
}

export async function updatePushReminders(userId: string, enabled: boolean) {
  const previousToken = await AsyncStorage.getItem(tokenKey);
  let token = previousToken;

  if (enabled) {
    const notifications = await import('expo-notifications');
    await notifications.setNotificationChannelAsync('activity-reminders', {
      name: 'Veiklų priminimai',
      importance: notifications.AndroidImportance.HIGH,
      lockscreenVisibility: notifications.AndroidNotificationVisibility.PRIVATE,
      sound: 'default',
    });
    let permissions = await notifications.getPermissionsAsync();
    if (!permissions.granted && permissions.canAskAgain) {
      permissions = await notifications.requestPermissionsAsync();
    }
    if (!permissions.granted) return 'permission-denied';

    const projectId = Constants.easConfig?.projectId ?? Constants.expoConfig?.extra?.eas?.projectId;
    if (!projectId) throw new Error('Trūksta programėlės projekto identifikatoriaus.');
    token = (await notifications.getExpoPushTokenAsync({ projectId })).data;
  }

  if (!token) return 'saved';
  const { data: { session }, error: sessionError } = await supabase.auth.getSession();
  if (sessionError) throw sessionError;
  if (session?.user.id !== userId) throw new Error('Prisijunkite iš naujo.');

  // Remember the token before enabling it so the device can disable it after a restart.
  if (enabled) await AsyncStorage.setItem(tokenKey, token);
  const { error } = await supabase.rpc('set_push_reminders', {
    p_token: token,
    p_enabled: enabled,
    p_previous_token: previousToken,
  });
  if (error) {
    if (enabled && previousToken) await AsyncStorage.setItem(tokenKey, previousToken);
    throw error;
  }
  return 'saved';
}
