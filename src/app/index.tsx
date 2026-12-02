import { Redirect } from 'expo-router';

import { useSession } from '@/providers/session-provider';

export default function RootRedirect() {
  const { session, camp, loading } = useSession();

  if (loading) {
    return null;
  }
  if (!session) {
    return <Redirect href="/login" />;
  }
  if (!camp) {
    return <Redirect href="/join" />;
  }
  return <Redirect href="/camp" />;
}
