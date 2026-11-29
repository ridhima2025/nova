import { Link, useRootNavigationState, useRouter } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { Image, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Icon } from '@/nova/design';
import { useNova } from '@/nova/store';
import { Button, color } from '@/nova/ui';

export default function WelcomeScreen() {
  const { data, ready, error, cloud } = useNova();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const navigationReady = Boolean(useRootNavigationState()?.key);
  const canContinue = ready && navigationReady && cloud.status !== 'restoring';
  const returningUser = Boolean(data.profile || cloud.userId);
  const label = !canContinue ? 'Loading NOVA…' : returningUser ? 'Open NOVA' : 'Get started';
  const continueButton = (
    <Pressable accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ disabled: !canContinue }}
      disabled={!canContinue} style={({ pressed }) => [styles.button, (pressed || !canContinue) && { opacity: 0.65 }]}>
      <Text style={styles.buttonText}>{label}</Text><Icon name="arrow" size={19} tint="#FFF" />
    </Pressable>
  );
  return <View style={styles.screen}>
    <StatusBar style="dark" />
    <ScrollView contentContainerStyle={[styles.body, {
      paddingTop: insets.top + 22, paddingBottom: insets.bottom + 24,
      paddingLeft: insets.left + 20, paddingRight: insets.right + 20,
    }]}>
      <View style={styles.brand}>
        <Image source={require('../../assets/images/nova-icon.png')} style={styles.mark} accessible={false} />
        <Text style={styles.wordmark}>NOVA</Text>
      </View>
      <Text style={styles.tagline}>YOUR WORLD. YOUR PACE.</Text>
      <View style={styles.hero}>
        <Image source={require('../../assets/images/nova-icon.png')} style={styles.art} resizeMode="contain" accessible={false} />
        <Text accessibilityRole="header" style={styles.title}>Explore freely.{'\n'}<Text style={styles.highlight}>Travel safely.</Text></Text>
        <Text style={styles.description}>Plan journeys, check in and keep help close.</Text>
      </View>
      <Text style={styles.reassurance}>A little reassurance, wherever you go.</Text>
      {!!error && <Text accessibilityLiveRegion="polite" style={styles.error}>{error}</Text>}
      {canContinue ? <Link href={returningUser ? '/modes' : '/onboarding'} push asChild>{continueButton}</Link> : continueButton}
      {canContinue && cloud.configured && !cloud.userId &&
        <Button label="Sign in or create account" tone="quiet" onPress={() => router.push('/email-sign-in')} />}
      <Text style={styles.privacy}>Privacy and control come first</Text>
    </ScrollView>
  </View>;
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: color.background },
  body: { flexGrow: 1, width: '100%', maxWidth: 550, alignSelf: 'center', gap: 18 },
  brand: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 8 },
  mark: { width: 44, height: 44, borderRadius: 13 },
  wordmark: { color: color.plum, fontWeight: '800', fontSize: 29 },
  tagline: { color: '#70419B', fontSize: 12, fontWeight: '700' },
  hero: { flexGrow: 1, justifyContent: 'center', alignItems: 'stretch', gap: 13, padding: 22,
    borderRadius: 26, minHeight: 355, backgroundColor: '#321F42' },
  art: { width: 174, height: 174, borderRadius: 26, alignSelf: 'center' },
  title: { color: '#FFF9FF', fontSize: 36, lineHeight: 40, letterSpacing: -1.1, fontWeight: '800' },
  highlight: { color: '#EBD3F3' },
  description: { color: '#F3E3F6', fontSize: 14, lineHeight: 20, maxWidth: 240 },
  reassurance: { color: color.muted, fontSize: 13 },
  privacy: { color: color.muted, fontSize: 12, textAlign: 'center' },
  error: { color: color.danger, textAlign: 'center' },
  button: { minHeight: 52, borderRadius: 16, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 9, backgroundColor: color.violet },
  buttonText: { color: '#FFF', fontWeight: '800', fontSize: 15 },
});
