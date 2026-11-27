import { router } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Icon } from '@/nova/design';
import { useNova } from '@/nova/store';
import { Button, color } from '@/nova/ui';

export default function WelcomeScreen() {
  const { data, ready, error, cloud } = useNova();
  const insets = useSafeAreaInsets();
  const label = !ready ? 'Loading NOVA…' : (data.profile || cloud.userId) ? 'Open NOVA' : 'Get started';
  return <View style={styles.screen}>
    <StatusBar style="dark" />
    <ScrollView contentContainerStyle={[styles.body, {
      paddingTop: insets.top + 22, paddingBottom: insets.bottom + 24,
      paddingLeft: insets.left + 20, paddingRight: insets.right + 20,
    }]}>
      <View style={styles.brand}><Text style={styles.wordmark}>NOVA</Text></View>
      <View style={styles.hero}>
        <View style={styles.art} aria-hidden>
          <View style={styles.outerRing} /><View style={styles.innerRing} /><View style={styles.orb}>
            <Icon name="spark" size={46} tint="#FFF0FC" />
          </View>
          <View style={[styles.artDot, { top: 37, right: 38 }]} />
          <View style={[styles.artDot, { bottom: 38, left: 32, width: 6, height: 6 }]} />
        </View>
        <Text accessibilityRole="header" style={styles.title}>Explore freely.{'\n'}<Text style={styles.highlight}>Travel safely.</Text></Text>
        <Text style={styles.description}>Plan journeys, check in and keep help close.</Text>
      </View>
      {!!error && <Text accessibilityLiveRegion="polite" style={styles.error}>{error}</Text>}
      <Pressable accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ disabled: !ready }}
        disabled={!ready} onPress={() => router.push(data.profile || cloud.userId ? '/modes' : '/onboarding')}
        style={({ pressed }) => [styles.button, (pressed || !ready) && { opacity: 0.65 }]}>
        <Text style={styles.buttonText}>{label}</Text><Icon name="arrow" size={19} tint="#FFF" />
      </Pressable>
      {ready && cloud.configured && !cloud.userId && cloud.status !== 'restoring' &&
        <Button label="Sign in or create account" tone="quiet" onPress={() => router.push('/phone-sign-in')} />}
    </ScrollView>
  </View>;
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: color.background },
  body: { flexGrow: 1, width: '100%', maxWidth: 550, alignSelf: 'center', gap: 18 },
  brand: { alignItems: 'center', paddingVertical: 8 },
  wordmark: { color: color.plum, fontWeight: '800', letterSpacing: 6, fontSize: 23 },
  hero: { flexGrow: 1, justifyContent: 'center', alignItems: 'center', gap: 13, padding: 16,
    borderRadius: 26, minHeight: 355, backgroundColor: '#452951',
    backgroundImage: 'linear-gradient(145deg, #382448, #694478)' },
  art: { position: 'relative', width: 174, height: 174, justifyContent: 'center', alignItems: 'center' },
  outerRing: { position: 'absolute', width: 170, height: 170, borderRadius: 85, borderWidth: 1, borderColor: '#BE9ACD9A' },
  innerRing: { position: 'absolute', width: 134, height: 134, borderRadius: 67, borderWidth: 1, borderColor: '#D6A6E3A1', backgroundColor: '#A776BF3D' },
  orb: { width: 93, height: 93, borderRadius: 46, backgroundColor: '#9A70B2', justifyContent: 'center', alignItems: 'center' },
  artDot: { position: 'absolute', width: 9, height: 9, borderRadius: 5, backgroundColor: '#F4B5A9' },
  title: { color: '#FFF9FF', fontSize: 36, lineHeight: 40, letterSpacing: -1.1, textAlign: 'center', fontWeight: '800' },
  highlight: { color: '#EBD3F3' },
  description: { color: '#F3E3F6', fontSize: 14, lineHeight: 20, textAlign: 'center' },
  error: { color: color.danger, textAlign: 'center' },
  button: { minHeight: 52, borderRadius: 16, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 9, backgroundColor: color.plum },
  buttonText: { color: '#FFF', fontWeight: '800', fontSize: 15 },
});
