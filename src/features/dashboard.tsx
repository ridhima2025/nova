import { router, useNavigation, type Href } from 'expo-router';
import { useState } from 'react';
import { Linking, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { Grid, Icon, IconBox, ListAction, Sheet, Tile, type IconName, typeStyle } from '@/nova/design';
import { journeyStatus, nextCheckIn, type Journey } from '@/nova/model';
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

type DashboardNavigation = { setParams(params: NonNullable<Extract<Href, object>['params']>): void };

function open(href: Href, navigation: DashboardNavigation) {
  if (typeof href === 'object' && href.pathname === '/modes') navigation.setParams(href.params ?? {});
  else router.push(href);
}

function ModeSwitch({ isGlobal }: { isGlobal: boolean }) {
  const navigation = useNavigation<DashboardNavigation>();
  return <View accessibilityRole="tablist" accessibilityLabel="Travel mode" style={styles.segment}>
    {(['Local', 'Global'] as const).map(mode => {
      const selected = (mode === 'Global') === isGlobal;
      return <Pressable key={mode} accessibilityRole="tab" accessibilityLabel={mode + ' mode'}
        accessibilityState={{ selected }} onPress={() => navigation.setParams({ mode: mode.toLowerCase() })}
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
  const navigation = useNavigation<DashboardNavigation>();
  const [destination, setDestination] = useState('');
  const today = new Date();
  const date = new Date(today.getTime() - today.getTimezoneOffset() * 60_000).toISOString().slice(0, 10);
  const upcoming = data.trips.filter(trip => trip.departure >= date)
    .sort((a, b) => a.departure.localeCompare(b.departure))[0];

  function start() {
    router.push({ pathname: '/journey-edit', params: { destination: destination.trim() } });
  }

  const active = [...data.journeys].reverse().find(journey => journey.status === 'active');
  const hero = isGlobal ? <View style={styles.hero}>
    <HeroArt isGlobal />
    <Text style={styles.heroTag}>TRAVEL PLANS</Text>
    <Text accessibilityRole="header" numberOfLines={2} style={styles.heroTitle}>{upcoming?.destination ?? 'Where to next?'}</Text>
    <Text numberOfLines={2} style={styles.heroDetail}>{upcoming ? upcoming.country + ' · ' + upcoming.departure : 'No upcoming trip'}</Text>
    <Pressable accessibilityRole="button" onPress={() => router.push('/trips')} style={styles.heroAction}>
      <Text style={typeStyle.label}>{upcoming ? 'View trips' : 'Plan a trip'}</Text><Icon name="arrow" size={16} />
    </Pressable>
  </View> : <View style={active ? styles.localCard : [styles.mapHero, wide && styles.wideMapHero]}>
    {active ? <JourneyPreview journey={active} wide={wide} /> : <View style={styles.mapPanel}>
      <MapArtwork wide={wide} />
      <View style={[styles.destination, styles.mapSearch]}>
        <Icon name="pin" size={16} />
        <TextInput accessibilityLabel="Journey destination" placeholder="Where are you headed?" placeholderTextColor={color.muted}
          maxLength={180} value={destination} onChangeText={setDestination} onSubmitEditing={start}
          returnKeyType="go" style={styles.input} />
        <Pressable accessibilityRole="button" accessibilityLabel="Continue to journey setup"
          onPress={start} style={styles.go}><Icon name="arrow" size={17} tint={color.violet} /></Pressable>
      </View>
    </View>}
  </View>;
  const shortcuts = <>
    <Text accessibilityRole="header" style={isGlobal ? typeStyle.section : styles.localHeading}>{isGlobal ? 'Travel tools' : 'Your day, with more confidence.'}</Text>
    {!isGlobal && <Text style={typeStyle.small}>Plan a journey or keep help close.</Text>}
    <Grid columns={isGlobal ? 2 : 3}>{(isGlobal ? global : local).map(item => <Tile key={item.title} name={item.name} title={item.title}
      paint={item.paint} compact={!isGlobal && !wide} onPress={() => open(item.href, navigation)} />)}</Grid>
  </>;
  const sos = !isGlobal && <View style={styles.alert}><ListAction name="sos" title="SOS · Emergency options" detail="Choose how to get help"
    paint="coral" onPress={() => router.push('/sos')} /></View>;
  const status = isGlobal ? <TravelSummary wide={wide} /> : <LocalSummary wide={wide} />;
  return <>
    <ModeSwitch isGlobal={isGlobal} />
    {!isGlobal && <DueJourney />}
    {wide ? <View style={styles.dashboardColumns}>
      <View style={[styles.column, styles.primaryColumn]}>{hero}{status}</View>
      <View style={[styles.column, styles.desktopTools]}>{shortcuts}{sos}</View>
    </View> : <>{hero}{shortcuts}{sos}{status}</>}
    {!data.profile && <ListAction name="profile" title="Set up your profile" onPress={() => router.push('/onboarding')} />}
  </>;
}

function JourneyPreview({ journey, wide }: { journey: Journey; wide: boolean }) {
  const now = useClock();
  const [error, setError] = useState('');
  const state = journeyStatus(journey, now);
  const label = state === 'active' ? 'In progress' : state === 'paused' ? 'Paused' :
    state === 'missed' ? 'Missed arrival' : 'Arrival due';
  return <>
    <View style={styles.journeyTop}>
      <IconBox name="route" size={34} />
      <Text accessibilityRole="header" style={[typeStyle.section, { flex: 1 }]}>Active journey</Text>
      <Text style={[styles.state, state === 'missed' && { backgroundColor: color.coral }]}>{label}</Text>
    </View>
    <Text style={typeStyle.label}>{journey.origin} → {journey.destination}</Text>
    <Text style={typeStyle.small}>ETA {time(journey.eta)}{state === 'active' ? ' · ' + Math.ceil((journey.eta - now) / 60000) + ' min left' : ''}</Text>
    <MapArtwork wide={wide} onPress={() => {
      const params = new URLSearchParams({ api: '1', origin: journey.origin, destination: journey.destination });
      Linking.openURL('https://www.google.com/maps/dir/?' + params).then(() => setError(''), () => setError('Maps could not open.'));
    }} />
    {!!error && <Text accessibilityLiveRegion="polite" style={typeStyle.small}>{error}</Text>}
    <ListAction name="clock" title="Open journey" detail="Check in or confirm arrival"
      onPress={() => router.push({ pathname: '/journey', params: { id: journey.id } })} />
  </>;
}

function MapArtwork({ onPress, wide }: { onPress?: () => void; wide: boolean }) {
  const mapStyle = [styles.map, wide && styles.wideMap];
  const graphic = <>
    <View aria-hidden pointerEvents="none" style={StyleSheet.absoluteFill}>
      <View style={styles.mapPark} /><View style={styles.mapParkSmall} />
      {[0, 1, 2, 3, 4].map(index => <View key={'h' + index} style={[styles.mapStreet, {
        top: (index * 26 - 9) + '%', transform: [{ rotate: index % 2 ? '-24deg' : '11deg' }],
      }]} />)}
      {[0, 1, 2, 3, 4].map(index => <View key={'v' + index} style={[styles.mapCross, {
        left: (index * 21 + 7) + '%', transform: [{ rotate: index % 2 ? '12deg' : '19deg' }],
      }]} />)}
      <View style={styles.mapRoute}>
        <View style={styles.routeStart} /><View style={styles.routeLine} />
        <View style={styles.routePin}><Icon name="pin" size={22} tint="#FFF" /></View>
      </View>
      <View style={styles.mapSidePin}><Icon name="pin" size={17} tint={color.violet} /></View>
    </View>
    <Text style={styles.mapBadge}>{onPress ? 'Illustration · Open directions' : 'Map illustration'}</Text>
  </>;
  return onPress ? <Pressable accessibilityRole="button" accessibilityLabel="Open journey directions in Maps"
    onPress={onPress} style={mapStyle}>{graphic}</Pressable> : <View style={mapStyle}>{graphic}</View>;
}

function DueJourney() {
  const { data } = useNova();
  const now = useClock();
  const due = data.journeys.find(journey => journeyStatus(journey, now) === 'missed') ??
    data.journeys.find(journey => journey.status === 'active' && !journey.arrivalPaused &&
      now >= Math.min(journey.eta, nextCheckIn(journey)));
  if (!due) return null;
  return <View style={styles.alert}>
    <ListAction name="bell" title={journeyStatus(due, now) === 'missed' ? 'Missed arrival' : now >= due.eta ? 'Arrival overdue' : 'Check-in due'}
      detail={due.destination} paint="coral"
      onPress={() => router.push({ pathname: '/journey', params: { id: due.id } })} />
  </View>;
}

function SummaryRail({ title, items, wide }: { title: string; items: (Shortcut & { detail: string })[]; wide: boolean }) {
  const navigation = useNavigation<DashboardNavigation>();
  const cards = items.map(item => <Pressable key={item.title} accessibilityRole="button"
    accessibilityLabel={item.title + ', ' + item.detail}
    style={({ pressed }) => [styles.summary, wide && styles.wideSummary, pressed && { backgroundColor: color.lavender }]}
    onPress={() => open(item.href, navigation)}>
    <IconBox name={item.name} paint={item.paint} size={28} />
    <Text style={typeStyle.label}>{item.title}</Text><Text numberOfLines={2} style={typeStyle.small}>{item.detail}</Text>
  </Pressable>);
  return <View style={{ gap: 8 }}>
    <Text accessibilityRole="header" style={typeStyle.section}>{title}</Text>
    {wide ? <View style={styles.summaryGrid}>{cards}</View> :
      <ScrollView horizontal accessibilityLabel={title} showsHorizontalScrollIndicator={false}
        contentContainerStyle={{ gap: 8, paddingBottom: 2 }}>{cards}</ScrollView>}
  </View>;
}

function LocalSummary({ wide }: { wide: boolean }) {
  const { data } = useNova();
  const now = useClock();
  const active = [...data.journeys].reverse().find(journey => journey.status === 'active');
  const next = data.journeys.filter(journey => journey.status === 'active')
    .sort((a, b) => nextCheckIn(a) - nextCheckIn(b))[0];
  const journeys = { pathname: '/modes', params: { tab: 'journeys' } } as const;
  return <SummaryRail wide={wide} title="Your safety status" items={[
    { name: 'route', title: 'Active journey', detail: active ? active.destination : 'None active',
      href: active ? { pathname: '/journey', params: { id: active.id } } : journeys },
    { name: 'clock', title: 'Next check-in', detail: next ? now >= nextCheckIn(next) ? 'Due now' : time(nextCheckIn(next)) : 'None scheduled',
      href: next ? { pathname: '/journey', params: { id: next.id } } : journeys, paint: 'sand' },
    { name: 'people', title: 'Trusted contacts', detail: data.contacts.length + ' saved', href: '/contacts', paint: 'mint' },
    { name: 'history', title: 'Journey history', detail: data.journeys.filter(item => item.status !== 'active').length + ' past journeys', href: journeys },
  ]} />;
}

function TravelSummary({ wide }: { wide: boolean }) {
  const { data } = useNova();
  const hotels = data.saved.filter(item => item.kind === 'Hotel').length +
    data.trips.filter(item => !!item.accommodation.trim()).length;
  return <SummaryRail wide={wide} title="Travel at a glance" items={[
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
  const alerts = data.journeys.filter(item => item.status === 'active' && !item.arrivalPaused && now >= Math.min(item.eta, nextCheckIn(item)));
  return <Sheet visible={visible} title="Notifications" close={close}>
    {alerts.length ? alerts.map(journey => <ListAction key={journey.id} name="bell"
      title={journey.destination} detail={journeyStatus(journey, now) === 'missed' ? 'Missed arrival' : now >= journey.eta ? 'Arrival overdue' : 'Check-in due'}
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
  localCard: { gap: 8, padding: 12, borderRadius: 20, backgroundColor: color.surface,
    borderWidth: 1, borderColor: color.border },
  mapHero: { marginHorizontal: -8 },
  wideMapHero: { marginHorizontal: 0 },
  wideMap: { height: 284 },
  mapPanel: { position: 'relative' },
  localHeading: { ...typeStyle.section, fontSize: 17 },
  mapSearch: { position: 'absolute', top: 9, left: 9, right: 9, backgroundColor: color.surface },
  journeyTop: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 8 },
  state: { color: color.plum, backgroundColor: color.lavender, paddingHorizontal: 9, paddingVertical: 5, borderRadius: 12, fontWeight: '700' },
  map: { height: 184, overflow: 'hidden', borderRadius: 18, backgroundColor: '#EAE4F1', justifyContent: 'flex-end',
    alignItems: 'center', padding: 10 },
  mapPark: { position: 'absolute', width: '35%', height: '64%', top: -15, left: '12%', borderRadius: 22, backgroundColor: '#DFE8DD' },
  mapParkSmall: { position: 'absolute', width: '33%', height: '68%', bottom: -25, right: '3%', borderRadius: 24, backgroundColor: '#DCE8DD' },
  mapStreet: { position: 'absolute', left: '-15%', width: '130%', height: 9, backgroundColor: '#FFF9FF' },
  mapCross: { position: 'absolute', top: '-40%', height: '185%', width: 7, backgroundColor: '#FFF9FF' },
  mapRoute: { position: 'absolute', left: '43%', right: '13%', top: '49%', flexDirection: 'row', alignItems: 'center', transform: [{ rotate: '-27deg' }] },
  routeStart: { height: 24, width: 24, borderWidth: 6, borderColor: '#DBC7EC', backgroundColor: color.violet, borderRadius: 12 },
  routeLine: { height: 3, flex: 1, backgroundColor: color.violet },
  routePin: { width: 25, height: 25, borderRadius: 13, backgroundColor: color.violet, alignItems: 'center', justifyContent: 'center' },
  mapSidePin: { position: 'absolute', left: '18%', bottom: 42, padding: 4, borderRadius: 10, backgroundColor: color.surface },
  mapBadge: { color: color.plum, backgroundColor: color.surface, borderRadius: 12, paddingHorizontal: 9, paddingVertical: 4,
    fontSize: 11, fontWeight: '700' },
  dashboardColumns: { flexDirection: 'row', gap: 14, alignItems: 'flex-start' },
  column: { flex: 1, minWidth: 0, gap: 11 },
  desktopTools: { padding: 16, backgroundColor: color.lavender, borderRadius: 20 },
  primaryColumn: { flex: 1.6 },
  alert: { backgroundColor: color.coral, borderRadius: 14 },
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
  input: { flex: 1, minWidth: 0, minHeight: 46, color: color.plum, fontSize: 14, paddingVertical: 8 },
  go: { alignItems: 'center', justifyContent: 'center', minWidth: 46, minHeight: 46, borderRadius: 13, backgroundColor: color.surface },
  heroAction: { alignSelf: 'flex-start', alignItems: 'center', flexDirection: 'row', gap: 7, borderRadius: 12,
    backgroundColor: '#FAEDFE', minHeight: 44, paddingHorizontal: 12 },
  summaryGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  wideSummary: { flex: 1, minWidth: 110 },
  summary: { width: 128, padding: 9, gap: 4, borderRadius: 14, borderWidth: 1, borderColor: color.border, backgroundColor: color.surface },
});
