import { useRouter, useLocalSearchParams, useNavigation } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useState } from 'react';
import { ActivityIndicator, Image, Pressable, ScrollView, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Assistant } from '@/features/assistant';
import { Circle } from '@/features/circle';
import { HomeDashboard, Notifications } from '@/features/dashboard';
import { JourneyList } from '@/features/journeys';
import { ProfileSummary } from '@/features/profile-summary';
import { Icon, IconButton, typeStyle } from '@/nova/design';
import { useNova } from '@/nova/store';
import { color, Notice } from '@/nova/ui';

const tabs = [
  ['Home', 'home'], ['Journeys', 'route'], ['Circle', 'circle'], ['Assistant', 'spark'], ['Profile', 'profile'],
] as const;
const titles = { Journeys: 'Your journeys', Circle: 'NOVA Circle', Assistant: 'NOVA Assistant', Profile: 'Your profile' };

export default function ModesScreen() {
  const router = useRouter();
  const navigation = useNavigation<{ setParams(params: { tab: string }): void }>();
  const params = useLocalSearchParams<{ mode?: string; tab?: string }>();
  const tab = tabs.find(([name]) => name.toLowerCase() === params.tab)?.[0] ?? 'Home';
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const { ready, data, error } = useNova();
  const [notifications, setNotifications] = useState(false);
  const name = data.profile?.name.trim().split(/\s+/)[0];
  const title = tab === 'Home' ? name ? 'Hi, ' + name : 'Welcome to NOVA' : titles[tab];
  const horizontal = width < 360 ? 12 : 19;
  const isChat = tab === 'Assistant' && ready;
  const wideHome = tab === 'Home' && width - insets.left - insets.right >= 760;

  return <View style={[styles.screen, { paddingTop: insets.top, paddingLeft: insets.left, paddingRight: insets.right }]}>
    <StatusBar style="dark" />
    <View style={[styles.header, wideHome && styles.wideHome, { paddingHorizontal: horizontal }]}>
      <View style={styles.brand}><Image source={require('../../assets/images/nova-icon.png')} style={styles.mark} accessible={false} />
        <Text style={styles.wordmark}>NOVA</Text></View>
      <View style={styles.headerActions}>
        <IconButton name="bell" label="Notifications" onPress={() => setNotifications(true)} />
        <Pressable accessibilityRole="button" accessibilityLabel="Emergency SOS" onPress={() => router.push('/sos')}
          style={({ pressed }) => [styles.sos, pressed && { opacity: 0.7 }]}>
          <Icon name="sos" size={17} tint={color.danger} /><Text style={styles.sosText}>SOS</Text>
        </Pressable>
      </View>
    </View>
    {isChat ? <Assistant horizontal={horizontal} title={title} error={error} /> :
      <ScrollView key={tab} keyboardShouldPersistTaps="handled"
        contentContainerStyle={[styles.content, { paddingHorizontal: horizontal }, wideHome && styles.wideHome]}>
        {(tab !== 'Home' || !ready) && <Text accessibilityRole="header" numberOfLines={2} style={typeStyle.title}>{title}</Text>}
        {tab === 'Journeys' && <Text style={typeStyle.small}>A little planning. More peace of mind.</Text>}
        {tab === 'Circle' && <Text style={typeStyle.small}>A space for support, on your terms.</Text>}
        {!!error && <Notice>{error}</Notice>}
        {!ready ? <ActivityIndicator accessibilityLabel="Loading NOVA" color={color.plum} /> : <>
          {tab === 'Home' && <HomeDashboard isGlobal={params.mode === 'global'} wide={wideHome} />}
          {tab === 'Journeys' && <JourneyList />}
          {tab === 'Circle' && <Circle />}
          {tab === 'Profile' && <ProfileSummary />}
        </>}
      </ScrollView>}
    <View style={[styles.bottomBar, { paddingBottom: Math.max(5, insets.bottom) }]}>
      <View accessibilityRole="tablist" accessibilityLabel="Main navigation" style={styles.bottomNav}>
        {tabs.map(([item, icon]) => <Pressable key={item} accessibilityRole="tab" accessibilityLabel={item}
          accessibilityState={{ selected: tab === item }} onPress={() => navigation.setParams({ tab: item.toLowerCase() })}
          style={({ pressed }) => [styles.navItem, pressed && { opacity: 0.65 }]}>
          <View style={[styles.navIcon, tab === item && styles.selected]}><Icon name={icon} size={19} /></View>
          <Text style={[styles.navText, tab === item && { fontWeight: '800', color: color.plum }]}>{item}</Text>
        </Pressable>)}
      </View>
    </View>
    {notifications && <Notifications visible close={() => setNotifications(false)} />}
  </View>;
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: color.background },
  header: { width: '100%', maxWidth: 840, alignSelf: 'center', flexDirection: 'row', alignItems: 'center',
    justifyContent: 'space-between', paddingTop: 8, paddingBottom: 7 },
  brand: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  mark: { width: 34, height: 34, borderRadius: 12 },
  wordmark: { color: color.plum, fontWeight: '800', fontSize: 19, letterSpacing: 3.8 },
  headerActions: { flexDirection: 'row', alignItems: 'center', gap: 7 },
  sos: { minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 10, borderRadius: 15, backgroundColor: color.coral },
  sosText: { color: color.danger, fontWeight: '800', fontSize: 12 },
  content: { width: '100%', maxWidth: 840, alignSelf: 'center', paddingTop: 4, paddingBottom: 16, gap: 11 },
  wideHome: { maxWidth: 1120 },
  bottomBar: { backgroundColor: color.surface, borderTopWidth: 1, borderColor: color.border },
  bottomNav: { width: '100%', maxWidth: 660, alignSelf: 'center', flexDirection: 'row', paddingHorizontal: 5, paddingTop: 4 },
  navItem: { flex: 1, minWidth: 0, minHeight: 50, alignItems: 'center', justifyContent: 'center', gap: 2, paddingVertical: 3 },
  navIcon: { width: 42, height: 26, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  selected: { backgroundColor: color.lavender },
  navText: { fontSize: 10, textAlign: 'center', color: color.muted, fontWeight: '600' },
});
