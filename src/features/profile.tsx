import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { Linking, Platform } from 'react-native';
import { enableReminders } from '@/nova/device';
import { MediaPreview } from '@/nova/media';
import { countries, emergencyDirectory, id, phoneNumber, validPhone, type Preferences, type Profile } from '@/nova/model';
import { pickPhoto, revokePhoto } from '@/nova/photo';
import { removeMedia, saveMedia } from '@/nova/storage';
import { useNova } from '@/nova/store';
import { Button, Card, Copy, Field, Heading, Notice, Row, Screen } from '@/nova/ui';

export function ProfileForm({ onboarding = false }: { onboarding?: boolean }) {
  const { ready } = useNova();
  return <Screen title={onboarding ? 'Make NOVA yours' : 'Personal information'}
    subtitle="Your profile is saved on this device.">
    {ready && <ProfileFields onboarding={onboarding} />}
  </Screen>;
}

function ProfileFields({ onboarding }: { onboarding: boolean }) {
  const { data, update } = useNova();
  const [name, setName] = useState(data.profile?.name ?? '');
  const [phone, setPhone] = useState(data.profile?.phone ?? '');
  const [country, setCountry] = useState(() => {
    const existing = data.profile?.country;
    return existing ? countries.includes(existing) ? existing : 'Other' : '';
  });
  const [customCountry, setCustomCountry] = useState(data.profile?.country && !countries.includes(data.profile.country) ? data.profile.country : '');
  const [photo, setPhoto] = useState(data.profile?.photo);
  const [draft, setDraft] = useState<string>();
  useEffect(() => () => { if (draft) revokePhoto(draft); }, [draft]);
  const [contactName, setContactName] = useState('');
  const [contactPhone, setContactPhone] = useState('');
  const [preferences, setPreferences] = useState(data.preferences);
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const selectedCountry = customCountry.trim() || (country === 'Other' ? '' : country);

  async function save() {
    if (!name.trim() || !validPhone(phone) || !selectedCountry) {
      setMessage('Enter your name, country and a valid phone number.');
      return;
    }
    if ((contactName || contactPhone) && (!contactName.trim() || !validPhone(contactPhone))) {
      setMessage('Enter both a contact name and a valid number, or leave both fields empty.');
      return;
    }
    if (!validPreferences(preferences)) {
      setMessage('Enter a check-in interval from 1 to 180 minutes and a valid emergency number, or leave that number blank.');
      return;
    }
    setBusy(true);
    setMessage('');
    let added: string | undefined;
    try {
      const profile: Profile = { name: name.trim(), phone: phoneNumber(phone), country: selectedCountry, photo };
      if (draft) {
        const file = id() + '.jpg';
        await saveMedia(draft, file);
        added = file;
        profile.photo = file;
      }
      const saved = await update(current => ({
        ...current, profile,
        preferences: onboarding ? { ...preferences, emergencyNumber: phoneNumber(preferences.emergencyNumber) } : current.preferences,
        contacts: onboarding && contactName.trim()
          ? [...current.contacts, {
            id: id(), name: contactName.trim(), phone: phoneNumber(contactPhone), primary: current.contacts.length === 0,
          }] : current.contacts,
      }));
      if (!saved) {
        if (added) await removeMedia(added);
        return;
      }
      const oldPhoto = data.profile?.photo;
      if (oldPhoto && oldPhoto !== profile.photo && !data.media.some(item => item.file === oldPhoto) && !data.posts.some(post => post.photo === oldPhoto)) {
        await removeMedia(oldPhoto).catch(() => {});
      }
      if (onboarding) router.replace('/modes');
      else if (router.canGoBack()) router.back();
      else router.replace({ pathname: '/modes', params: { tab: 'profile' } });
    } catch {
      setMessage('The profile photo could not be saved.');
    } finally {
      setBusy(false);
    }
  }

  return <>
    <Field label="Name" value={name} onChangeText={setName} maxLength={80} />
    <Field label="Phone number" value={phone} onChangeText={setPhone} keyboardType="phone-pad" maxLength={30} />
    <Heading>Country</Heading>
    <Row>{countries.map(item => <Button key={item} label={item}
      selected={item === country || (item === 'Other' && !!customCountry)}
      tone={item === country || (item === 'Other' && !!customCountry) ? 'primary' : 'quiet'}
      onPress={() => { setCountry(item); setCustomCountry(''); }} />)}</Row>
    {(country === 'Other' || !!customCountry) && <Field label="Country name" value={customCountry} onChangeText={setCustomCountry} maxLength={80} />}
    <Heading>Profile photo</Heading>
    {(draft || photo) && <MediaPreview kind="photo" uri={draft} file={draft ? undefined : photo} />}
    <Row>
      <Button label="Choose photo" tone="quiet" onPress={async () => {
        try { const uri = await pickPhoto(); if (uri) setDraft(uri); }
        catch { setMessage('The photo picker could not be opened.'); }
      }} />
      <Button label="Take a photo" tone="quiet" onPress={() => router.push('/capture')} />
      {(draft || photo) && <Button label="Remove photo" tone="quiet" onPress={() => { setDraft(undefined); setPhoto(undefined); }} />}
    </Row>
    {data.media.filter(item => item.kind === 'photo').map(item => <Button key={item.id} tone="quiet"
      label={'Use photo from ' + new Date(item.createdAt).toLocaleString()}
      onPress={() => { setDraft(undefined); setPhoto(item.file); }} />)}
    {onboarding && <>
      <Card><Heading>Trusted contact</Heading><Copy>You can add a contact now or do it later.</Copy>
        <Field label="Contact name" value={contactName} onChangeText={setContactName} maxLength={80} />
        <Field label="Contact number" value={contactPhone} onChangeText={setContactPhone} keyboardType="phone-pad" maxLength={30} />
      </Card>
      <PreferenceFields value={preferences} onChange={setPreferences} />
      <Card><Heading>Permissions</Heading><Copy>Camera and microphone are requested when you capture media. Location is optional and used in the foreground. Reminders depend on device or browser support.</Copy></Card>
    </>}
    {!!message && <Notice>{message}</Notice>}
    <Button label={busy ? 'Saving…' : onboarding ? 'Continue to NOVA' : 'Save profile'} disabled={busy} onPress={save} />
  </>;
}

type SettingsSection = 'emergency' | 'privacy' | 'permissions' | 'notifications';
function PreferenceFields({ value, onChange, section }: {
  value: Preferences; onChange: (value: Preferences) => void; section?: SettingsSection;
}) {
  const [interval, setInterval] = useState(String(value.interval));
  return <Card>
    <Heading>{section === 'privacy' ? 'Location sharing' : section === 'notifications' ? 'Journey reminders' : 'Emergency preferences'}</Heading>
    {(!section || section === 'emergency') && <>
    <Field label="Check-in interval in minutes" value={interval} keyboardType="numeric" maxLength={3}
      onChangeText={text => { setInterval(text); onChange({ ...value, interval: Number(text) }); }} />
    <Field label="Custom emergency number (optional)" value={value.emergencyNumber} keyboardType="phone-pad" maxLength={30}
      onChangeText={emergencyNumber => onChange({ ...value, emergencyNumber })} />
    </>}
    {(!section || section === 'notifications') && <Button label={value.reminders ? 'Reminders enabled' : 'Reminders paused'} selected={value.reminders} tone="quiet"
      onPress={() => onChange({ ...value, reminders: !value.reminders })} />}
    {(!section || section === 'privacy') && <Button label={value.locationSharing ? 'Offer location in SOS drafts' : 'Keep location out of SOS drafts'} selected={value.locationSharing} tone="quiet"
      onPress={() => onChange({ ...value, locationSharing: !value.locationSharing })} />}
    {(!section || section === 'emergency') && <>
    <Button label={value.escalation === 'warn' ? 'Missed check-in: warn me' : 'Missed check-in: offer SOS actions'} tone="quiet"
      onPress={() => onChange({ ...value, escalation: value.escalation === 'warn' ? 'offer-sos' : 'warn' })} />
    <Copy>Escalation is a local prompt. You decide whether to call or share a message.</Copy>
    </>}
  </Card>;
}

function validPreferences(value: Preferences) {
  return Number.isInteger(value.interval) && value.interval >= 1 && value.interval <= 180 &&
    (!value.emergencyNumber.trim() || /^\+?\d{2,15}$/.test(phoneNumber(value.emergencyNumber)));
}

export function Settings() {
  const { section: requested } = useLocalSearchParams<{ section?: string }>();
  const { ready } = useNova();
  const labels = { emergency: 'Emergency settings', privacy: 'Privacy', permissions: 'Permissions', notifications: 'Notifications' };
  const section = requested && Object.hasOwn(labels, requested) ? requested as SettingsSection : undefined;
  return <Screen title={section ? labels[section] : 'App preferences'}>
    {ready && <SettingsFields key={section ?? 'all'} section={section} />}
  </Screen>;
}
function SettingsFields({ section }: { section?: SettingsSection }) {
  const { data, update, reset } = useNova();
  const [value, setValue] = useState(data.preferences);
  const [confirm, setConfirm] = useState(false);
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  return <>
    {section !== 'permissions' && <>
    <PreferenceFields value={value} onChange={setValue} section={section} />
    <Button label="Save preferences" onPress={async () => {
      if (!validPreferences(value)) { setMessage('Check the interval and emergency number.'); return; }
      if (await update(current => ({ ...current, preferences: { ...value, emergencyNumber: phoneNumber(value.emergencyNumber) } }))) setMessage('Preferences saved.');
    }} />
    </>}
    {(!section || section === 'permissions' || section === 'notifications') && <Card><Heading>App permissions</Heading><Copy>Manage camera, microphone, location and notification access in your device or browser settings.</Copy>
      {Platform.OS !== 'web' && <Button label="Open device settings" tone="quiet" onPress={() => Linking.openSettings().catch(() => setMessage('Device settings could not be opened.'))} />}
      <Button label="Request reminder permission" tone="quiet" onPress={async () => {
        try { setMessage(await enableReminders() ? 'Reminder permission granted.' : 'System reminders are unavailable or permission is disabled.'); }
        catch { setMessage('Reminder permission could not be requested.'); }
      }} />
    </Card>}
      {(!section || section === 'emergency') && data.profile?.country === 'India' && <Button label="India emergency number source" tone="quiet"
        onPress={() => Linking.openURL(emergencyDirectory.India.source).catch(() => setMessage('Source could not be opened.'))} />}
    {!!message && <Notice>{message}</Notice>}
    {(!section || section === 'privacy') && <Card><Heading>Local data</Heading><Copy>Deleting local data removes your profile, journeys, trips, posts and saved captures from this installation.</Copy>
      {confirm ? <Row>
        <Button label="Keep my data" tone="quiet" onPress={() => setConfirm(false)} />
        <Button label="Confirm delete all local data" tone="danger" disabled={busy} onPress={async () => {
          setBusy(true);
          if (await reset()) router.replace('/');
          setBusy(false);
        }} />
      </Row> : <Button label="Delete local data" tone="danger" onPress={() => setConfirm(true)} />}
    </Card>}
  </>;
}
