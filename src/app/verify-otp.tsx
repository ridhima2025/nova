import { useRootNavigationState, useRouter, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { useNova } from '@/nova/store';
import { Button, Copy, Field, Notice, Row, Screen } from '@/nova/ui';

export default function VerifyOtp() {
  const router = useRouter();
  const navigationReady = Boolean(useRootNavigationState()?.key);
  const { register } = useLocalSearchParams<{ register?: string }>();
  const { cloud } = useNova();
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState<'verify' | 'resend'>();
  const [resendAt, setResendAt] = useState(() => Date.now() + 30_000);
  const [message, setMessage] = useState('');
  const phone = cloud.pendingPhone;
  const openPhoneSignIn = () => { if (navigationReady) router.dismissTo('/phone-sign-in'); };

  async function submit(action: 'verify' | 'resend') {
    if (!navigationReady || busy || !phone) return;
    if (action === 'resend' && Date.now() < resendAt) {
      setMessage('Wait at least 30 seconds before requesting another code.');
      return;
    }
    setBusy(action);
    setMessage('');
    try {
      if (action === 'verify') {
        await cloud.verifyCode(phone, code);
        router.dismissTo({ pathname: '/modes', params: { tab: 'profile' } });
      } else {
        await cloud.sendCode(phone, register === '1');
        setResendAt(Date.now() + 30_000);
        setCode('');
        setMessage('A new code was requested. Use the latest SMS.');
      }
    } catch (failure) {
      setMessage(failure instanceof Error ? failure.message : 'Verification could not be completed.');
    } finally { setBusy(undefined); }
  }

  return <Screen title="Verify phone number">
    {phone ? <>
      <Copy>Enter the six-digit code sent to {phone}.</Copy>
      <Field label="Verification code" value={code} onChangeText={text => setCode(text.replace(/\D/g, ''))}
        keyboardType="number-pad" autoComplete="one-time-code" textContentType="oneTimeCode" maxLength={6} editable={!busy} />
      {!!message && <Notice>{message}</Notice>}
      <Button label={busy === 'verify' ? 'Verifying…' : 'Verify and sign in'} disabled={!navigationReady || !!busy || code.length !== 6} onPress={() => submit('verify')} />
      <Row><Button label={busy === 'resend' ? 'Requesting…' : 'Resend code'} tone="quiet" disabled={!navigationReady || !!busy} onPress={() => submit('resend')} />
        <Button label="Change number" tone="quiet" disabled={!navigationReady || !!busy} onPress={openPhoneSignIn} /></Row>
    </> : <>
      <Copy>Request a verification code to continue.</Copy>
      <Button label="Enter phone number" disabled={!navigationReady} onPress={openPhoneSignIn} />
    </>}
  </Screen>;
}
