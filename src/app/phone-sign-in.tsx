import { useRootNavigationState, useRouter } from 'expo-router';
import { useState } from 'react';
import { CloudError } from '@/nova/cloud/client';
import { useNova } from '@/nova/store';
import { Button, Copy, Field, Notice, Row, Screen } from '@/nova/ui';

export default function PhoneSignIn() {
  const router = useRouter();
  const navigationReady = Boolean(useRootNavigationState()?.key);
  const { cloud } = useNova();
  const [phone, setPhone] = useState(cloud.pendingPhone ?? '');
  const [register, setRegister] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function submit() {
    if (!navigationReady || busy) return;
    setBusy(true);
    setError('');
    try {
      await cloud.sendCode(phone, register);
      router.push({ pathname: '/verify-otp', params: { register: register ? '1' : '0' } });
    } catch (failure) {
      if (failure instanceof CloudError && failure.status > 0) {
        const details = [`HTTP ${failure.status}`, failure.code, failure.requestId && `request ${failure.requestId}`].filter(Boolean);
        setError(`${failure.message} (${details.join(' · ')})`);
      } else setError(failure instanceof Error ? failure.message : 'The code could not be sent.');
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
        <Button label={busy ? 'Sending…' : 'Send verification code'} disabled={!navigationReady || busy || !phone.trim() || cloud.status === 'restoring'} onPress={submit} />
      </>}
    <Button label={cloud.userId ? 'Back to Profile' : 'Continue as guest'} tone="quiet" disabled={!navigationReady || busy}
      onPress={() => { if (navigationReady) router.dismissTo({ pathname: '/modes', params: { tab: 'profile' } }); }} />
  </Screen>;
}
