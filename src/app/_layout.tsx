import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { KeyboardProvider } from 'react-native-keyboard-controller';

import { SessionProvider } from '@/providers/session-provider';

export default function RootLayout() {
  return (
    <KeyboardProvider>
      <SessionProvider>
        <StatusBar style="dark" />
        <Stack
          screenOptions={{
            headerShown: false,
            contentStyle: { backgroundColor: '#f7f7f8' },
          }}
        />
      </SessionProvider>
    </KeyboardProvider>
  );
}
