import { router } from 'expo-router';
import { useState } from 'react';
import { useNova } from '@/nova/store';
import { Button, Copy, Field, Notice, Row, Screen } from '@/nova/ui';

export default function PhoneSignIn() {
  const { cloud } = useNova();
  const [phone, setPhone] = useState(cloud.pendingPhone ?? '');
  const [register, setRegister] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function submit() {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      await cloud.sendCode(phone, register);
      router.push({ pathname: '/verify-otp', params: { register: register ? '1' : '0' } });
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'The code could not be sent.');
    } finally { setBusy(false); }
  }

  return <Screen title={register ? 'Create account' : 'Sign in'} subtitle="Verify your phone number with a one-time SMS code.">
    {!cloud.configured ? <Notice>{cloud.message ?? 'Cloud sign-in is unavailable. You can continue as a guest.'}</Notice> :
      cloud.userId ? <Copy>You’re already signed in. Manage your account from Profile.</Copy> : <>
        <Row>
          <Button label="Sign in" selected={!register} tone={!register ? 'primary' : 'quiet'} disabled={busy} onPress={() => setRegister(false)} />
          <Button label="Create account" selected={register} tone={register ? 'primary' : 'quiet'} disabled={busy} onPress={() => setRegister(true)} />
        </Row>
        <Field label="Phone number with country code" value={phone} onChangeText={setPhone}
          placeholder="+91 98765 43210" keyboardType="phone-pad" autoComplete="tel" maxLength={30} editable={!busy} />
        {!!error && <Notice>{error}</Notice>}
        <Button label={busy ? 'Sending…' : 'Send verification code'} disabled={busy || !phone.trim() || cloud.status === 'restoring'} onPress={submit} />
      </>}
    <Button label={cloud.userId ? 'Back to Profile' : 'Continue as guest'} tone="quiet" disabled={busy}
      onPress={() => router.dismissTo({ pathname: '/modes', params: { tab: 'profile' } })} />
  </Screen>;
}
