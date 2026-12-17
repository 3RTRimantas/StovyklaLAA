import { useRouter } from 'expo-router';
import { useState } from 'react';
import type { ReactNode } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import type { TextInputProps } from 'react-native';
import { KeyboardAwareScrollView, KeyboardStickyView } from 'react-native-keyboard-controller';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';

export function CampForm({ title, children, onBack, footer, showBack = true }: {
  title: string;
  children: ReactNode;
  onBack?: () => void;
  footer?: ReactNode;
  showBack?: boolean;
}) {
  const router = useRouter();
  const { bottom } = useSafeAreaInsets();
  const [footerHeight, setFooterHeight] = useState(0);
  return (
    <SafeAreaView style={styles.safe}>
      <KeyboardAwareScrollView
        style={styles.scroll}
        contentContainerStyle={styles.content}
        keyboardShouldPersistTaps="handled"
        bottomOffset={(footer ? footerHeight : 0) + 12}
      >
        {showBack && (
          <Pressable
            accessibilityRole="button"
            onPress={onBack ?? (() => router.canGoBack() ? router.back() : router.replace('/'))}
            style={styles.back}
          >
            <Text style={styles.backText}>‹ Atgal</Text>
          </Pressable>
        )}
        <Text accessibilityRole="header" style={styles.title}>{title}</Text>
        {children}
      </KeyboardAwareScrollView>
      {footer && (
        <KeyboardStickyView
          offset={{ opened: bottom }}
          onLayout={({ nativeEvent }) => setFooterHeight(nativeEvent.layout.height)}
          style={styles.footer}
        >
          <View style={styles.footerContent}>{footer}</View>
        </KeyboardStickyView>
      )}
    </SafeAreaView>
  );
}

export function CampField({ label, multiline, ...input }: TextInputProps & { label: string }) {
  return (
    <View style={styles.field}>
      <Text style={styles.label}>{label}</Text>
      <TextInput
        accessibilityLabel={label}
        placeholderTextColor="#68736d"
        {...input}
        multiline={multiline}
        style={[styles.input, multiline && styles.multiline, input.style]}
      />
    </View>
  );
}

export function CampAction({ children, onPress, disabled, secondary, danger }: {
  children: string;
  onPress: () => void;
  disabled?: boolean;
  secondary?: boolean;
  danger?: boolean;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      style={[styles.button, secondary && styles.secondary, danger && styles.danger,
        danger && secondary && styles.dangerSecondary, disabled && styles.disabled]}
    >
      <Text style={[styles.buttonText, secondary && styles.secondaryText,
        danger && secondary && styles.dangerSecondaryText]}>{children}</Text>
    </Pressable>
  );
}

export function CampMessage({ children, error }: { children: string; error?: boolean }) {
  return <Text accessibilityRole={error ? 'alert' : undefined} style={error ? styles.error : styles.help}>{children}</Text>;
}

export function campErrorMessage(error: unknown, fallback: string) {
  if (error instanceof Error) return error.message;
  if (error && typeof error === 'object' && 'code' in error && error.code === 'P0001'
    && 'message' in error && typeof error.message === 'string') return error.message;
  return fallback;
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: '#f7f7f8' },
  scroll: { flex: 1 },
  content: { width: '100%', maxWidth: 640, alignSelf: 'center', padding: 18, paddingBottom: 40, gap: 14 },
  footer: { backgroundColor: '#f7f7f8', borderTopColor: '#dce4df', borderTopWidth: StyleSheet.hairlineWidth },
  footerContent: { width: '100%', maxWidth: 640, alignSelf: 'center', paddingHorizontal: 18, paddingVertical: 8, gap: 6 },
  back: { alignSelf: 'flex-start', paddingVertical: 6, paddingRight: 12 },
  backText: { color: '#2f6f4f', fontSize: 16, fontWeight: '600' },
  title: { color: '#1c1c1e', fontSize: 26, fontWeight: '700', marginBottom: 4 },
  field: { gap: 6 },
  label: { color: '#26332a', fontSize: 15, fontWeight: '600' },
  input: { minHeight: 47, color: '#1c1c1e', borderWidth: 1, borderColor: '#d1d5db', borderRadius: 10, paddingHorizontal: 12, paddingVertical: 10, backgroundColor: '#fff', fontSize: 16 },
  multiline: { minHeight: 94, textAlignVertical: 'top' },
  button: { minHeight: 45, padding: 11, backgroundColor: '#2f6f4f', borderWidth: 1, borderColor: '#2f6f4f', borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
  secondary: { backgroundColor: '#fff', borderColor: '#cbd8d0' },
  danger: { backgroundColor: '#a12922', borderColor: '#a12922' },
  dangerSecondary: { backgroundColor: '#fff', borderColor: '#e1c0bd' },
  dangerSecondaryText: { color: '#a12922' },
  disabled: { opacity: 0.6 },
  buttonText: { color: '#fff', fontSize: 15, fontWeight: '600', textAlign: 'center' },
  secondaryText: { color: '#2f6f4f' },
  help: { color: '#4b5563', fontSize: 14, lineHeight: 20 },
  error: { color: '#a12922', fontSize: 14, lineHeight: 20 },
});
