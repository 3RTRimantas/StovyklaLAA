import { tz } from '@date-fns/tz';
import { format, isSameDay, parseISO } from 'date-fns';
import { lt } from 'date-fns/locale';

import type { Activity } from './types';

const inCampTime = tz('Europe/Vilnius');
const eventDate = new Intl.DateTimeFormat('lt-LT', { dateStyle: 'long', timeZone: 'UTC' });

export function formatEventDates(startsOn: string, endsOn: string): string {
  const start = eventDate.format(new Date(startsOn));
  return startsOn === endsOn ? start : `${start} – ${eventDate.format(new Date(endsOn))}`;
}

export function toDayKey(iso: string): string {
  return /^\d{4}-\d{2}-\d{2}$/.test(iso)
    ? iso
    : format(parseISO(iso), 'yyyy-MM-dd', { in: inCampTime });
}

export function toTimeInput(iso: string): string {
  return format(parseISO(iso), 'HH:mm', { in: inCampTime });
}

export function normalizeTimeInput(value: string): string | null {
  const input = value.trim();
  const compact = /^(\d{1,2})(\d{2})$/.exec(input);
  const parts = compact ?? /^(\d{1,2})(?:[:.,](\d{1,2}))?$/.exec(input);
  if (!parts) return null;

  const [, hours, minutes = '00'] = parts;
  if (Number(hours) > 23 || Number(minutes) > 59) return null;
  return `${hours.padStart(2, '0')}:${minutes.padStart(2, '0')}`;
}

export function isCampDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value) || value.startsWith('0000')) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

export function groupByDay(activities: Activity[]): Map<string, Activity[]> {
  const days = new Map<string, Activity[]>();
  for (const activity of activities) {
    const key = toDayKey(activity.starts_at);
    const list = days.get(key) ?? [];
    list.push(activity);
    days.set(key, list);
  }
  for (const list of days.values()) {
    list.sort((a, b) => a.starts_at.localeCompare(b.starts_at));
  }
  return new Map([...days.entries()].sort(([a], [b]) => a.localeCompare(b)));
}

export function campDays(startsOn: string, endsOn: string): string[] {
  const days: string[] = [];
  const end = parseISO(endsOn);
  let cursor = parseISO(startsOn);
  while (cursor <= end) {
    days.push(format(cursor, 'yyyy-MM-dd'));
    cursor = new Date(cursor.getFullYear(), cursor.getMonth(), cursor.getDate() + 1);
  }
  return days;
}

export function formatDayLabel(dayKey: string): string {
  return format(parseISO(dayKey), 'EEEE, MMMM d', { locale: lt });
}

export function formatDayShort(dayKey: string): string {
  return format(parseISO(dayKey), 'EEE d', { locale: lt });
}

export function formatTimeRange(activity: Pick<Activity, 'starts_at' | 'ends_at'>): string {
  const start = parseISO(activity.starts_at);
  const from = toTimeInput(activity.starts_at);
  if (!activity.ends_at) {
    return from;
  }
  const end = parseISO(activity.ends_at);
  if (isSameDay(start, end, { in: inCampTime })) {
    return `${from}–${toTimeInput(activity.ends_at)}`;
  }
  return `${from}–${format(end, 'HH:mm, MMM d', { locale: lt, in: inCampTime })}`;
}
