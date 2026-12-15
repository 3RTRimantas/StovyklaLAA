import AsyncStorage from '@react-native-async-storage/async-storage';
import { isRunningInExpoGo } from 'expo';
import Constants from 'expo-constants';
import { Platform } from 'react-native';

import { supabase } from './supabase';

const tokenKey = 'stovyklalaa.activity-reminders-token';
const channelId = 'activity-reminders';
const preferenceKey = (userId: string) => `stovyklalaa.activity-reminders.${userId}`;

type Notifications = typeof import('expo-notifications');
type Permission = 'granted' | 'requestable' | 'blocked';
export type PushReminderState = { optedIn: boolean; permission: Permission };

export const canUsePushReminders =
  Platform.OS === 'android' && !isRunningInExpoGo() &&
  Constants.expoConfig?.extra?.androidPushConfigured === true;

let pending: Promise<unknown> = Promise.resolve();

function runInOrder<T>(operation: () => Promise<T>) {
  const next = pending.then(operation);
  pending = next.catch(() => {});
  return next;
}

async function getPermission(notifications: Notifications): Promise<Permission> {
  const permissions = await notifications.getPermissionsAsync();
  const channel = await notifications.getNotificationChannelAsync(channelId);
  if (channel?.importance === notifications.AndroidImportance.NONE) return 'blocked';
  if (permissions.granted && permissions.status === 'granted') return 'granted';
  return permissions.canAskAgain && !permissions.granted ? 'requestable' : 'blocked';
}

async function createChannel(notifications: Notifications) {
  await notifications.setNotificationChannelAsync(channelId, {
    name: 'Veiklų priminimai',
    importance: notifications.AndroidImportance.HIGH,
    lockscreenVisibility: notifications.AndroidNotificationVisibility.PRIVATE,
    sound: 'default',
  });
}

async function sessionHeader(userId: string) {
  const { data: { session }, error } = await supabase.auth.getSession();
  if (error) throw error;
  if (session?.user.id !== userId) throw new Error('Prisijunkite iš naujo.');
  return `Bearer ${session.access_token}`;
}

async function getRegistration(userId: string, token: string) {
  const authorization = await sessionHeader(userId);
  const { data, error } = await supabase.rpc('push_reminders_enabled', { p_token: token })
    .setHeader('Authorization', authorization);
  if (error) throw error;
  return data === true;
}

async function setRegistration(userId: string, token: string, enabled: boolean, previousToken: string | null) {
  const authorization = await sessionHeader(userId);
  const { error } = await supabase.rpc('set_push_reminders', {
    p_token: token, p_enabled: enabled, p_previous_token: previousToken,
  }).setHeader('Authorization', authorization);
  if (error) throw error;
}

async function registerDevice(userId: string, notifications: Notifications, previousToken: string | null) {
  const projectId = Constants.easConfig?.projectId ?? Constants.expoConfig?.extra?.eas?.projectId;
  if (!projectId) throw new Error('Trūksta programėlės projekto identifikatoriaus.');
  const { data: token } = await notifications.getExpoPushTokenAsync({ projectId });
  await AsyncStorage.setItem(tokenKey, token);
  try {
    await setRegistration(userId, token, true, previousToken);
  } catch (error) {
    if (previousToken) await AsyncStorage.setItem(tokenKey, previousToken);
    else await AsyncStorage.removeItem(tokenKey);
    throw error;
  }
}

export function readPushReminders(userId: string): Promise<PushReminderState> {
  return runInOrder(async () => {
    const preference = await AsyncStorage.getItem(preferenceKey(userId));
    const notifications = await import('expo-notifications');
    const permission = await getPermission(notifications);
    if (preference === 'off') return { optedIn: false, permission };

    const token = await AsyncStorage.getItem(tokenKey);
    const registered = token ? await getRegistration(userId, token) : false;
    if (registered && !preference) await AsyncStorage.setItem(preferenceKey(userId), 'on');
    const optedIn = registered || preference === 'on';
    if (optedIn && permission === 'granted' && !registered) {
      await createChannel(notifications);
      await registerDevice(userId, notifications, token);
    }
    return { optedIn, permission };
  });
}

export function updatePushReminders(userId: string, enabled: boolean): Promise<PushReminderState> {
  return runInOrder(async () => {
    const notifications = await import('expo-notifications');
    const previousToken = await AsyncStorage.getItem(tokenKey);
    if (!enabled) {
      if (previousToken) await setRegistration(userId, previousToken, false, previousToken);
      await AsyncStorage.setItem(preferenceKey(userId), 'off');
      return { optedIn: false, permission: await getPermission(notifications) };
    }

    // Android requires the channel before requesting or using notification permission.
    await createChannel(notifications);
    let permission = await getPermission(notifications);
    if (permission === 'requestable') {
      await notifications.requestPermissionsAsync();
      permission = await getPermission(notifications);
    }
    if (permission !== 'granted') {
      return { optedIn: await AsyncStorage.getItem(preferenceKey(userId)) === 'on', permission };
    }

    await registerDevice(userId, notifications, previousToken);
    await AsyncStorage.setItem(preferenceKey(userId), 'on');
    return { optedIn: true, permission };
  });
}
