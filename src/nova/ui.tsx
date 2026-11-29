import { useRootNavigationState, useRouter } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import type { ReactNode } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, TextInput, View, type TextInputProps } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useNova } from './store';

export const color = {
  background: '#F8F5FA', surface: '#FFFFFF', plum: '#382448', muted: '#66586D',
  violet: '#70449C', lavender: '#EEE5F6', border: '#E5DCE9', coral: '#FBE2DC', danger: '#872E3B',
};

export function Button({ label, onPress, tone = 'primary', selected, disabled }: {
  label: string; onPress: () => void; tone?: 'primary' | 'quiet' | 'danger';
  selected?: boolean; disabled?: boolean;
}) {
  return <Pressable accessibilityRole="button" accessibilityLabel={label}
    accessibilityState={{ selected, disabled }} disabled={disabled} onPress={onPress}
    style={({ pressed }) => [styles.button, styles[tone], (pressed || disabled) && { opacity: 0.65 }]}>
    <Text style={[styles.buttonText, tone !== 'primary' && { color: tone === 'danger' ? color.danger : color.plum }]}>{label}</Text>
  </Pressable>;
}
export function Field({ label, ...props }: TextInputProps & { label: string }) {
  return <View style={{ gap: 6 }}>
    <Text style={styles.label}>{label}</Text>
    <TextInput {...props} accessibilityLabel={label} placeholderTextColor={color.muted}
      style={[styles.field, props.multiline && { minHeight: 88, textAlignVertical: 'top' }]} />
  </View>;
}
export function Card({ children, tone }: { children: ReactNode; tone?: 'coral' | 'lavender' }) {
  return <View style={[styles.card, tone && { backgroundColor: color[tone], borderWidth: 0 }]}>{children}</View>;
}
export function Copy({ children }: { children: ReactNode }) {
  return <Text style={styles.copy}>{children}</Text>;
}
export function Heading({ children }: { children: ReactNode }) {
  return <Text accessibilityRole="header" style={styles.heading}>{children}</Text>;
}
export function Notice({ children }: { children: ReactNode }) {
  return <Text accessibilityLiveRegion="polite" style={styles.notice}>{children}</Text>;
}
export function Row({ children }: { children: ReactNode }) {
  return <View style={styles.row}>{children}</View>;
}
export function Screen({ title, subtitle, children }: { title: string; subtitle?: string; children: ReactNode }) {
  const router = useRouter();
  const navigationReady = Boolean(useRootNavigationState()?.key);
  const insets = useSafeAreaInsets();
  const { ready, error } = useNova();
  return <View style={[styles.screen, { paddingTop: insets.top, paddingLeft: insets.left, paddingRight: insets.right }]}>
    <StatusBar style="dark" />
    <ScrollView keyboardShouldPersistTaps="handled"
      contentContainerStyle={[styles.body, { paddingBottom: insets.bottom + 30 }]}>
      <View style={styles.screenHeader}>
        <Button label="‹ Back" tone="quiet" disabled={!navigationReady} onPress={() => {
          if (navigationReady) {
            if (router.canGoBack()) router.back();
            else router.replace('/modes');
          }
        }} />
        <Text style={styles.brand}>NOVA</Text>
      </View>
      <Text accessibilityRole="header" style={styles.title}>{title}</Text>
      {!!subtitle && <Copy>{subtitle}</Copy>}
      {!!error && <Notice>{error}</Notice>}
      {ready ? children : <ActivityIndicator accessibilityLabel="Loading NOVA" color={color.plum} />}
    </ScrollView>
  </View>;
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: color.background },
  body: { width: '100%', maxWidth: 680, alignSelf: 'center', paddingHorizontal: 16, paddingTop: 10, gap: 11 },
  screenHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  brand: { color: color.plum, fontSize: 12, fontWeight: '800', letterSpacing: 4 },
  title: { color: color.plum, fontSize: 30, fontWeight: '800', letterSpacing: -0.7 },
  heading: { color: color.plum, fontSize: 16, fontWeight: '800' },
  copy: { color: color.muted, fontSize: 14, lineHeight: 21 },
  label: { color: color.plum, fontWeight: '600', fontSize: 14 },
  button: { minHeight: 44, borderRadius: 14, justifyContent: 'center', paddingVertical: 10, paddingHorizontal: 15 },
  buttonText: { color: '#FFF', fontSize: 14, fontWeight: '700', textAlign: 'center' },
  primary: { backgroundColor: color.violet },
  quiet: { backgroundColor: color.lavender },
  danger: { backgroundColor: color.coral },
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  field: { backgroundColor: color.surface, borderColor: color.border, borderWidth: 1, borderRadius: 13, color: color.plum, minHeight: 46, padding: 12, fontSize: 16 },
  card: { gap: 10, backgroundColor: color.surface, borderColor: color.border, borderWidth: 1, borderRadius: 16, padding: 12 },
  notice: { color: color.danger, backgroundColor: color.coral, padding: 12, borderRadius: 12, fontSize: 14, lineHeight: 20 },
});
