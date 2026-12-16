import { Redirect, useLocalSearchParams } from 'expo-router';

export default function LegacyActivityLink() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return typeof id === 'string'
    ? <Redirect href={{ pathname: '/event/activity/[id]', params: { id } }} />
    : <Redirect href="/event" />;
}
