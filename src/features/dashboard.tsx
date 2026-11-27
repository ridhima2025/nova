import { router, type Href } from 'expo-router';
import { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { Grid, Icon, IconBox, ListAction, Sheet, Tile, type IconName, typeStyle } from '@/nova/design';
import { journeyStatus, nextCheckIn } from '@/nova/model';
import { useClock } from '@/nova/reminders';
import { useNova } from '@/nova/store';
import { color, Copy } from '@/nova/ui';

type Shortcut = { name: IconName; title: string; href: Href; paint?: 'mint' | 'sand' | 'coral' };
const local: Shortcut[] = [
  { name: 'route', title: 'Start journey', href: '/journey-edit' },
  { name: 'people', title: 'Trusted contacts', href: '/contacts', paint: 'mint' },
  { name: 'clock', title: 'Safety check-ins', href: { pathname: '/modes', params: { tab: 'journeys' } }, paint: 'sand' },
  { name: 'shield', title: 'Nearby safe places', href: '/places', paint: 'mint' },
  { name: 'camera', title: 'Quick Capture', href: '/capture', paint: 'sand' },
  { name: 'mic', title: 'Voice Assistant', href: { pathname: '/modes', params: { tab: 'assistant' } } },
];
const global: Shortcut[] = [
  { name: 'plane', title: 'Plan a trip', href: '/trips' },
  { name: 'globe', title: 'Destination insights', href: '/destination', paint: 'mint' },
  { name: 'list', title: 'Travel checklist', href: '/checklist', paint: 'sand' },
  { name: 'bed', title: 'Saved accommodation', href: { pathname: '/travel-info', params: { kind: 'Hotel' } } },
  { name: 'sos', title: 'Emergency resources', href: { pathname: '/destination', params: { category: 'emergency' } }, paint: 'coral' },
  { name: 'file', title: 'Travel documents', href: { pathname: '/travel-info', params: { kind: 'Document reference' } }, paint: 'mint' },
  { name: 'camera', title: 'Quick Capture', href: '/capture', paint: 'sand' },
  { name: 'bed', title: 'Find accommodation', href: { pathname: '/destination', params: { category: 'accommodation' } } },
];

function open(href: Href) {
  if (typeof href === 'object' && href.pathname === '/modes') router.setParams(href.params ?? {});
  else router.push(href);
}

function ModeSwitch({ isGlobal }: { isGlobal: boolean }) {
  return <View accessibilityRole="tablist" accessibilityLabel="Travel mode" style={styles.segment}>
    {(['Local', 'Global'] as const).map(mode => {
      const selected = (mode === 'Global') === isGlobal;
      return <Pressable key={mode} accessibilityRole="tab" accessibilityLabel={mode + ' mode'}
        accessibilityState={{ selected }} onPress={() => router.setParams({ mode: mode.toLowerCase() })}
        style={({ pressed }) => [styles.segmentItem, selected && styles.segmentSelected, pressed && { opacity: 0.7 }]}>
        <Icon name={mode === 'Local' ? 'pin' : 'globe'} size={17} />
        <Text style={typeStyle.label}>{mode}</Text>
      </Pressable>;
    })}
  </View>;
}

function HeroArt({ isGlobal }: { isGlobal: boolean }) {
  return <View aria-hidden pointerEvents="none" style={styles.art}>
    <View style={styles.orbitOuter} /><View style={styles.orbitMiddle} /><View style={styles.orbitInner} />
    <View style={styles.artPoint} /><View style={styles.artPointSmall} />
    <View style={styles.artIcon}><Icon name={isGlobal ? 'plane' : 'pin'} size={22} tint="#FAEAFB" /></View>
  </View>;
}

export function HomeDashboard({ isGlobal, wide = false }: { isGlobal: boolean; wide?: boolean }) {
  const { data } = useNova();
  const [destination, setDestination] = useState('');
  const today = new Date();
  const date = new Date(today.getTime() - today.getTimezoneOffset() * 60_000).toISOString().slice(0, 10);
  const upcoming = data.trips.filter(trip => trip.departure >= date)
    .sort((a, b) => a.departure.localeCompare(b.departure))[0];

  function start() {
    router.push({ pathname: '/journey-edit', params: { destination: destination.trim() } });
  }

  const hero = <View style={styles.hero}>
      <HeroArt isGlobal={isGlobal} />
      <Text style={styles.heroTag}>{isGlobal ? 'TRAVEL PLANS' : 'JOURNEY PLANNER'}</Text>
      <Text accessibilityRole="header" numberOfLines={2} style={styles.heroTitle}>
        {isGlobal ? upcoming?.destination ?? 'Where to next?' : 'Where are you headed?'}
      </Text>
      {isGlobal ? <>
        <Text numberOfLines={2} style={styles.heroDetail}>{upcoming ? upcoming.country + ' · ' + upcoming.departure : 'No upcoming trip'}</Text>
        <Pressable accessibilityRole="button" onPress={() => router.push('/trips')} style={styles.heroAction}>
          <Text style={typeStyle.label}>{upcoming ? 'View trips' : 'Plan a trip'}</Text><Icon name="arrow" size={16} />
        </Pressable>
      </> : <View style={styles.destination}>
        <Icon name="pin" size={19} />
        <TextInput accessibilityLabel="Journey destination" placeholder="Enter a destination" placeholderTextColor={color.muted}
          maxLength={180} value={destination} onChangeText={setDestination} onSubmitEditing={start}
          returnKeyType="go" style={styles.input} />
        <Pressable accessibilityRole="button" accessibilityLabel="Continue to journey setup"
          onPress={start} style={styles.go}><Icon name="arrow" size={19} tint="#FFF" /></Pressable>
      </View>}
    </View>;
  const shortcuts = <>
    <Text accessibilityRole="header" style={typeStyle.section}>{isGlobal ? 'Travel tools' : 'Quick access'}</Text>
    <Grid>{(isGlobal ? global : local).map(item => <Tile key={item.title} name={item.name} title={item.title}
      paint={item.paint} onPress={() => open(item.href)} />)}</Grid>
  </>;
  const status = isGlobal ? <TravelSummary /> : <LocalSummary />;
  return <>
    <ModeSwitch isGlobal={isGlobal} />
    {!isGlobal && <DueJourney />}
    {wide ? <View style={styles.dashboardColumns}>
      <View style={styles.column}>{hero}{status}</View>
      <View style={styles.column}>{shortcuts}</View>
    </View> : <>{hero}{shortcuts}{status}</>}
    {!data.profile && <ListAction name="profile" title="Set up your profile" onPress={() => router.push('/onboarding')} />}
  </>;
}

function DueJourney() {
  const { data } = useNova();
  const now = useClock();
  const due = data.journeys.find(journey => journey.status === 'active' &&
    now >= Math.min(journey.eta, nextCheckIn(journey)));
  if (!due) return null;
  return <View style={styles.alert}>
    <ListAction name="bell" title={now >= due.eta ? 'Arrival overdue' : 'Check-in due'}
      detail={due.destination} paint="coral"
      onPress={() => router.push({ pathname: '/journey', params: { id: due.id } })} />
  </View>;
}

function SummaryRail({ title, items }: { title: string; items: (Shortcut & { detail: string })[] }) {
  return <View style={{ gap: 8 }}>
    <Text accessibilityRole="header" style={typeStyle.section}>{title}</Text>
    <ScrollView horizontal accessibilityLabel={title} showsHorizontalScrollIndicator={false}
      contentContainerStyle={{ gap: 8, paddingBottom: 2 }}>
      {items.map(item => <Pressable key={item.title} accessibilityRole="button"
        accessibilityLabel={item.title + ', ' + item.detail}
        style={({ pressed }) => [styles.summary, pressed && { backgroundColor: color.lavender }]}
        onPress={() => open(item.href)}>
        <IconBox name={item.name} paint={item.paint} size={28} />
        <Text style={typeStyle.label}>{item.title}</Text><Text numberOfLines={2} style={typeStyle.small}>{item.detail}</Text>
      </Pressable>)}
    </ScrollView>
  </View>;
}

function LocalSummary() {
  const { data } = useNova();
  const now = useClock();
  const active = [...data.journeys].reverse().find(journey => journey.status === 'active');
  const next = data.journeys.filter(journey => journey.status === 'active')
    .sort((a, b) => nextCheckIn(a) - nextCheckIn(b))[0];
  const journeys = { pathname: '/modes', params: { tab: 'journeys' } } as const;
  return <SummaryRail title="Your safety status" items={[
    { name: 'route', title: 'Active journey', detail: active ? active.destination : 'None active',
      href: active ? { pathname: '/journey', params: { id: active.id } } : journeys },
    { name: 'clock', title: 'Next check-in', detail: next ? now >= nextCheckIn(next) ? 'Due now' : time(nextCheckIn(next)) : 'None scheduled',
      href: next ? { pathname: '/journey', params: { id: next.id } } : journeys, paint: 'sand' },
    { name: 'people', title: 'Trusted contacts', detail: data.contacts.length + ' saved', href: '/contacts', paint: 'mint' },
    { name: 'history', title: 'Journey history', detail: data.journeys.filter(item => item.status !== 'active').length + ' past journeys', href: journeys },
  ]} />;
}

function TravelSummary() {
  const { data } = useNova();
  const hotels = data.saved.filter(item => item.kind === 'Hotel').length +
    data.trips.filter(item => !!item.accommodation.trim()).length;
  return <SummaryRail title="Travel at a glance" items={[
    { name: 'plane', title: 'Saved trips', detail: data.trips.length + ' planned', href: '/trips' },
    { name: 'list', title: 'Checklist', detail: data.checklist.filter(item => item.done).length + ' / ' + data.checklist.length + ' ready', href: '/checklist', paint: 'mint' },
    { name: 'bed', title: 'Stays', detail: hotels + ' saved', href: { pathname: '/travel-info', params: { kind: 'Hotel' } }, paint: 'sand' },
    { name: 'file', title: 'Documents', detail: data.saved.filter(item => item.kind === 'Document reference').length + ' saved',
      href: { pathname: '/travel-info', params: { kind: 'Document reference' } } },
  ]} />;
}

export function Notifications({ visible, close }: { visible: boolean; close: () => void }) {
  const { data } = useNova();
  const now = useClock();
  const alerts = data.journeys.filter(item => item.status === 'active' && now >= Math.min(item.eta, nextCheckIn(item)));
  return <Sheet visible={visible} title="Notifications" close={close}>
    {alerts.length ? alerts.map(journey => <ListAction key={journey.id} name="bell"
      title={journey.destination} detail={journeyStatus(journey, now) === 'overdue' ? 'Arrival overdue' : 'Check-in due'}
      paint="coral" onPress={() => { close(); router.push({ pathname: '/journey', params: { id: journey.id } }); }} />)
      : <Copy>No journey alerts right now.</Copy>}
    <ListAction name="settings" title="Notification preferences" onPress={() => {
      close(); router.push({ pathname: '/settings', params: { section: 'notifications' } });
    }} />
  </Sheet>;
}

function time(value: number) {
  return new Date(value).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
}

const styles = StyleSheet.create({
  dashboardColumns: { flexDirection: 'row', gap: 14, alignItems: 'flex-start' },
  column: { flex: 1, minWidth: 0, gap: 11 },
  alert: { backgroundColor: '#FCF0EB', borderRadius: 14 },
  segment: { flexDirection: 'row', gap: 3, padding: 3, borderRadius: 14, backgroundColor: color.lavender },
  segmentItem: { flex: 1, minHeight: 44, borderRadius: 11, flexDirection: 'row', justifyContent: 'center', alignItems: 'center', gap: 6 },
  segmentSelected: { backgroundColor: color.surface, boxShadow: '0 1px 5px #39234617' },
  hero: { position: 'relative', gap: 8, overflow: 'hidden', borderRadius: 22, padding: 15, backgroundColor: '#42264F', backgroundImage: 'linear-gradient(120deg, #382448, #694478)' },
  heroTag: { color: '#EAD8F2', fontSize: 10, letterSpacing: 1.3, fontWeight: '700' },
  heroTitle: { color: '#FFF9FF', fontSize: 23, lineHeight: 28, fontWeight: '800', letterSpacing: -0.55 },
  heroDetail: { color: '#EAD8F2', fontSize: 13, paddingRight: 35 },
  art: { position: 'absolute', top: -37, right: -52, width: 205, height: 190, alignItems: 'center', justifyContent: 'center' },
  orbitOuter: { position: 'absolute', width: 181, height: 181, borderRadius: 92, borderWidth: 1, borderColor: '#C894E163' },
  orbitMiddle: { position: 'absolute', width: 143, height: 143, borderRadius: 75, borderWidth: 1, borderColor: '#DAA8E474', backgroundColor: '#AD77CE36' },
  orbitInner: { width: 99, height: 99, borderRadius: 50, borderWidth: 1, borderColor: '#F0BFE67A', backgroundColor: '#915DA652' },
  artIcon: { position: 'absolute', width: 41, height: 41, borderRadius: 15, backgroundColor: '#835595', alignItems: 'center', justifyContent: 'center', transform: [{ rotate: '-15deg' }] },
  artPoint: { position: 'absolute', top: 49, left: 30, width: 8, height: 8, borderRadius: 5, backgroundColor: '#F3AD9D' },
  artPointSmall: { position: 'absolute', top: 19, left: 78, width: 5, height: 5, borderRadius: 5, backgroundColor: '#E9C4EF' },
  destination: { flexDirection: 'row', alignItems: 'center', gap: 7, backgroundColor: '#FFF9FF', borderRadius: 13, paddingLeft: 10 },
  input: { flex: 1, minWidth: 0, minHeight: 46, color: color.plum, fontSize: 15, paddingVertical: 8 },
  go: { alignItems: 'center', justifyContent: 'center', minWidth: 46, minHeight: 46, borderRadius: 13, backgroundColor: '#6A4880' },
  heroAction: { alignSelf: 'flex-start', alignItems: 'center', flexDirection: 'row', gap: 7, borderRadius: 12,
    backgroundColor: '#FAEDFE', minHeight: 44, paddingHorizontal: 12 },
  summary: { width: 128, padding: 9, gap: 4, borderRadius: 14, borderWidth: 1, borderColor: color.border, backgroundColor: color.surface },
});
