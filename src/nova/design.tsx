import { SymbolView, type SymbolViewProps } from 'expo-symbols';
import type { ReactNode } from 'react';
import { KeyboardAvoidingView, Modal, Platform, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { color } from './ui';

const symbols = {
  home: ['house', 'home'], route: ['point.topleft.down.to.point.bottomright.curvepath', 'route'],
  circle: ['person.2', 'group'], spark: ['sparkles', 'auto_awesome'], profile: ['person.crop.circle', 'account_circle'],
  bell: ['bell', 'notifications'], sos: ['exclamationmark.shield', 'emergency'], pin: ['location', 'location_on'],
  globe: ['globe', 'public'], people: ['person.2', 'groups'], clock: ['clock', 'schedule'],
  shield: ['shield.lefthalf.filled', 'shield'], camera: ['camera', 'photo_camera'], mic: ['mic', 'mic'],
  plane: ['airplane', 'flight'], list: ['checklist', 'checklist'], bed: ['bed.double', 'hotel'],
  file: ['doc.text', 'description'], arrow: ['arrow.up.right', 'arrow_outward'], right: ['chevron.right', 'chevron_right'],
  check: ['checkmark', 'check'], plus: ['plus', 'add'], heart: ['heart', 'favorite'], chat: ['bubble', 'chat_bubble'],
  more: ['ellipsis', 'more_horiz'], lock: ['lock', 'lock'], settings: ['slider.horizontal.3', 'tune'],
  send: ['arrow.up', 'arrow_upward'], stop: ['stop.fill', 'stop'], help: ['info.circle', 'info'],
  close: ['xmark', 'close'], back: ['chevron.left', 'chevron_left'], sound: ['speaker.wave.2', 'volume_up'],
  image: ['photo', 'image'], history: ['clock.arrow.circlepath', 'history'],
} as const satisfies Record<string, readonly [NonNullable<Extract<SymbolViewProps['name'], object>['ios']>, NonNullable<Extract<SymbolViewProps['name'], object>['web']>]>;

export type IconName = keyof typeof symbols;
type Paint = 'lavender' | 'mint' | 'coral' | 'sand';
export const paints = {
  lavender: { background: '#EEE5F8', ink: '#624189' },
  mint: { background: '#E7F0E8', ink: '#355C49' },
  coral: { background: '#FBE8E1', ink: '#922F47' },
  sand: { background: '#F5EEDF', ink: '#745525' },
};

export function Icon({ name, size = 20, tint = color.plum }: { name: IconName; size?: number; tint?: string }) {
  const [ios, material] = symbols[name];
  return <View aria-hidden style={{ width: size, height: size, alignItems: 'center', justifyContent: 'center' }}>
    <SymbolView name={{ ios, android: material, web: material }} size={size} tintColor={tint} />
  </View>;
}
export function IconBox({ name, paint = 'lavender', size = 36 }: { name: IconName; paint?: Paint; size?: number }) {
  return <View style={[styles.iconBox, { width: size, height: size, backgroundColor: paints[paint].background }]}>
    <Icon name={name} size={Math.round(size * 0.53)} tint={paints[paint].ink} />
  </View>;
}
export function IconButton({ name, label, onPress, disabled, danger = false }: {
  name: IconName; label: string; onPress: () => void; disabled?: boolean; danger?: boolean;
}) {
  return <Pressable accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ disabled }}
    disabled={disabled} onPress={onPress}
    style={({ pressed }) => [styles.iconButton, danger && { backgroundColor: paints.coral.background }, (pressed || disabled) && styles.pressed]}>
    <Icon name={name} tint={danger ? paints.coral.ink : color.plum} />
  </Pressable>;
}
export function Chip({ label, paint = 'lavender' }: { label: string; paint?: Paint }) {
  return <View style={[styles.chip, { backgroundColor: paints[paint].background }]}>
    <View aria-hidden style={[styles.dot, { backgroundColor: paints[paint].ink }]} />
    <Text style={[styles.chipText, { color: paints[paint].ink }]}>{label}</Text>
  </View>;
}
export function ChipButton({ label, name, onPress, selected, disabled }: {
  label: string; name?: IconName; onPress: () => void; selected?: boolean; disabled?: boolean;
}) {
  return <Pressable accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ selected, disabled }}
    disabled={disabled} onPress={onPress} style={({ pressed }) => [
      styles.pill, selected && styles.pillSelected, (pressed || disabled) && styles.pressed,
    ]}>
    {name && <Icon name={name} size={17} tint={selected ? '#FFF' : color.plum} />}
    <Text style={[styles.actionText, selected && { color: '#FFF' }]}>{label}</Text>
  </Pressable>;
}
export function Grid({ children, columns = 2 }: { children: ReactNode[]; columns?: 2 | 3 }) {
  return <View style={{ gap: 9 }}>
    {Array.from({ length: Math.ceil(children.length / columns) }, (_, index) => (
      <View key={index} style={styles.gridRow}>
        {Array.from({ length: columns }, (_, column) =>
          <View key={column} style={styles.cell}>{children[index * columns + column]}</View>)}
      </View>
    ))}
  </View>;
}
export function Tile({ name, title, detail, paint, onPress, compact }: {
  name: IconName; title: string; detail?: string; paint?: Paint; onPress: () => void; compact?: boolean;
}) {
  return <Pressable accessibilityRole="button" accessibilityLabel={title} accessibilityHint={detail}
    onPress={onPress} style={({ pressed }) => [styles.tile, compact && styles.compactTile, pressed && styles.tilePressed]}>
    {compact ? <Icon name={name} size={20} tint={color.violet} /> :
      <View style={styles.tileTop}><IconBox name={name} paint={paint} size={31} /><Icon name="arrow" size={13} tint={color.muted} /></View>}
    <Text style={[styles.actionText, compact && styles.compactLabel]}>{title}</Text>
    {detail && <Text numberOfLines={2} style={styles.small}>{detail}</Text>}
  </Pressable>;
}
export function ListAction({ name, title, detail, onPress, paint }: {
  name: IconName; title: string; detail?: string; onPress: () => void; paint?: Paint;
}) {
  return <Pressable accessibilityRole="button" accessibilityLabel={title} accessibilityHint={detail}
    onPress={onPress} style={({ pressed }) => [styles.listAction, pressed && styles.tilePressed]}>
    <IconBox name={name} paint={paint} />
    <View style={{ flex: 1 }}><Text style={styles.actionText}>{title}</Text>
      {detail && <Text style={styles.small}>{detail}</Text>}
    </View>
    <Icon name="right" size={16} tint={color.muted} />
  </Pressable>;
}
export function Avatar({ name, size = 38 }: { name: string; size?: number }) {
  const initials = name.trim().split(/\s+/).slice(0, 2).map(part => Array.from(part)[0]).join('').toLocaleUpperCase();
  return <View aria-hidden style={[styles.avatar, { width: size, height: size, borderRadius: size / 2 }]}>
    <Text style={[styles.avatarText, { fontSize: Math.round(size * 0.32) }]}>{initials || 'N'}</Text>
  </View>;
}
export function Sheet({ visible, title, close, children }: {
  visible: boolean; title: string; close: () => void; children: ReactNode;
}) {
  const insets = useSafeAreaInsets();
  return <Modal visible={visible} transparent animationType="fade" onRequestClose={close}>
    <KeyboardAvoidingView style={styles.overlay} behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      pointerEvents="box-none">
      <Pressable accessible={false} importantForAccessibility="no" style={StyleSheet.absoluteFill} onPress={close} />
      <View accessibilityViewIsModal style={[styles.sheet, { paddingBottom: Math.max(14, insets.bottom) }]}>
        <View aria-hidden style={styles.handle} />
        <View style={styles.sheetHeading}>
          <Text accessibilityRole="header" style={styles.sheetTitle}>{title}</Text>
          <IconButton name="close" label={'Close ' + title} onPress={close} />
        </View>
        <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={styles.sheetBody}>{children}</ScrollView>
      </View>
    </KeyboardAvoidingView>
  </Modal>;
}

export const typeStyle = StyleSheet.create({
  title: { color: color.plum, fontSize: 31, lineHeight: 36, letterSpacing: -0.9, fontWeight: '800' },
  section: { color: color.plum, fontSize: 17, lineHeight: 22, fontWeight: '800', letterSpacing: -0.2 },
  body: { color: color.plum, fontSize: 14, lineHeight: 21 },
  small: { color: color.muted, fontSize: 12, lineHeight: 17 },
  label: { color: color.plum, fontSize: 13, lineHeight: 18, fontWeight: '700' },
});
const styles = StyleSheet.create({
  iconBox: { alignItems: 'center', justifyContent: 'center', borderRadius: 10 },
  iconButton: { width: 44, height: 44, borderRadius: 15, backgroundColor: color.lavender, alignItems: 'center', justifyContent: 'center' },
  pressed: { opacity: 0.65 },
  chip: { flexDirection: 'row', alignItems: 'center', alignSelf: 'flex-start', gap: 5, borderRadius: 99, paddingHorizontal: 9, paddingVertical: 4 },
  dot: { width: 5, height: 5, borderRadius: 3 },
  chipText: { fontSize: 11, fontWeight: '700' },
  pill: { minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 12, paddingVertical: 7, borderRadius: 99, backgroundColor: color.lavender },
  pillSelected: { backgroundColor: color.plum },
  actionText: typeStyle.label,
  small: typeStyle.small,
  gridRow: { flexDirection: 'row', alignItems: 'stretch', gap: 9 },
  cell: { flex: 1, minWidth: 0 },
  tile: { flex: 1, gap: 5, minHeight: 75, padding: 10, borderRadius: 16, borderWidth: 1, borderColor: color.border, backgroundColor: color.surface },
  compactTile: { minHeight: 64, padding: 7, borderWidth: 0, borderRadius: 12 },
  compactLabel: { fontSize: 12 },
  tileTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  tilePressed: { backgroundColor: color.lavender },
  listAction: { flexDirection: 'row', alignItems: 'center', gap: 11, minHeight: 58, paddingHorizontal: 10, paddingVertical: 6, borderRadius: 13 },
  avatar: { alignItems: 'center', justifyContent: 'center', backgroundColor: color.lavender },
  avatarText: { color: color.plum, fontWeight: '800' },
  overlay: { flex: 1, justifyContent: 'flex-end', alignItems: 'center', backgroundColor: '#23172E66' },
  sheet: { width: '100%', maxWidth: 600, maxHeight: '82%', borderTopLeftRadius: 28, borderTopRightRadius: 28, backgroundColor: color.background },
  handle: { alignSelf: 'center', marginTop: 8, width: 34, height: 4, borderRadius: 9, backgroundColor: color.border },
  sheetHeading: { paddingHorizontal: 18, paddingVertical: 5, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 },
  sheetTitle: { ...typeStyle.section, flex: 1 },
  sheetBody: { paddingHorizontal: 18, paddingVertical: 8, gap: 12 },
});
