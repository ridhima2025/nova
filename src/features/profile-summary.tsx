import { CloudAccount } from './cloud-account';
import { router, type Href } from 'expo-router';
import { StyleSheet, Text, View } from 'react-native';
import { Avatar, Chip, IconBox, ListAction, type IconName, typeStyle } from '@/nova/design';
import { MediaPreview } from '@/nova/media';
import { useNova } from '@/nova/store';
import { color } from '@/nova/ui';

const settings: { name: IconName; title: string; detail?: string; href: Href }[] = [
  { name: 'sos', title: 'Emergency settings', detail: 'Emergency number and check-ins', href: { pathname: '/settings', params: { section: 'emergency' } } },
  { name: 'lock', title: 'Privacy', detail: 'Location sharing and local data', href: { pathname: '/settings', params: { section: 'privacy' } } },
  { name: 'shield', title: 'Permissions', href: { pathname: '/settings', params: { section: 'permissions' } } },
  { name: 'settings', title: 'App preferences', href: '/settings' },
];

export function ProfileSummary() {
  const { data } = useNova();
  const profile = data.profile;
  return <>
    <View style={styles.profile}>
      {profile?.photo ? <MediaPreview file={profile.photo} kind="photo" avatarLabel={profile.name} /> :
        profile ? <Avatar name={profile.name} size={52} /> : <IconBox name="profile" size={50} />}
      <View style={{ flex: 1, gap: 4 }}>
        <Text style={typeStyle.section}>{profile?.name ?? 'Local profile'}</Text>
        {profile && <Text style={typeStyle.small}>{profile.country}</Text>}
        <Chip label="On this device" />
      </View>
    </View>
    <View style={styles.group}>
      <ListAction name="profile" title={profile ? 'Personal information' : 'Set up local profile'}
        onPress={() => router.push(profile ? '/profile' : '/onboarding')} />
      <ListAction name="people" title="Trusted contacts" detail={data.contacts.length + ' saved'} paint="mint"
        onPress={() => router.push('/contacts')} />
      <ListAction name="camera" title="Private capture library"
        onPress={() => router.push({ pathname: '/capture', params: { library: '1' } })} />
    </View>
    <CloudAccount />
    <Text accessibilityRole="header" style={typeStyle.section}>Settings</Text>
    <View style={styles.group}>{settings.map(({ href, ...item }) => <ListAction key={item.title} {...item}
      onPress={() => router.push(href)} />)}</View>
    <Text style={[typeStyle.small, { textAlign: 'center' }]}>Your data. Your choice.</Text>
  </>;
}
const styles = StyleSheet.create({
  profile: { flexDirection: 'row', alignItems: 'center', gap: 13, backgroundColor: color.lavender, borderRadius: 20, padding: 13 },
  group: { backgroundColor: color.surface, borderColor: color.border, borderWidth: 1, borderRadius: 17, padding: 4 },
});
