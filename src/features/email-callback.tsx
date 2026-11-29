import { useRootNavigationState, useRouter, useLocalSearchParams } from 'expo-router';
import { useRef, useState } from 'react';
import { clearEmailVerifier, emailCallbackParams, readEmailVerifier, type EmailFlow } from '@/nova/cloud/email';
import { useNova } from '@/nova/store';
import { Button, Copy, Field, Notice, Screen } from '@/nova/ui';

export function EmailCallback({ flow }: { flow: EmailFlow }) {
  const router = useRouter();
  const navigationReady = Boolean(useRootNavigationState()?.key);
  const { code, problem } = emailCallbackParams(useLocalSearchParams<{
    code?: string; error?: string; error_code?: string; '#'?: string;
  }>());
  const { cloud } = useNova();
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const submitting = useRef(false);
  const access = useRef<{ code: string; token: string } | undefined>(undefined);
  const reset = flow === 'reset-password';

  async function submit() {
    const client = cloud.emailClient;
    if (!navigationReady || !client || !code || submitting.current) return;
    setMessage('');
    if (reset && password.length < 8) {
      setMessage('Use at least 8 characters for your new password.');
      return;
    }
    submitting.current = true;
    setBusy(true);
    try {
      if (access.current?.code !== code) {
        const verifier = await readEmailVerifier(flow);
        access.current = { code, token: await client.exchangeEmailCode(code, verifier) };
        await clearEmailVerifier(flow).catch(() => {});
      }
      if (reset) await client.updateRecoveredPassword(access.current.token, password);
      else await client.releaseEmailGrant(access.current.token);
      access.current = undefined;
      setPassword('');
      router.replace({ pathname: '/email-sign-in', params: { completed: reset ? 'reset' : 'confirmed' } });
    } catch (failure) {
      setMessage(failure instanceof Error ? failure.message : 'Could not use this email link. Request a new one.');
    } finally {
      submitting.current = false;
      setBusy(false);
    }
  }

  return <Screen title={reset ? 'Choose a new password' : 'Confirm your email'}>
    {code && cloud.configured ? <>
      <Copy>{reset ? 'Set a new password for the account that requested this reset.' : 'Finish confirming your email to sign in.'}</Copy>
      {reset && <Field label="New password" value={password} onChangeText={setPassword} secureTextEntry
        autoCapitalize="none" autoComplete="new-password" editable={!busy} />}
      {!!message && <Notice>{message}</Notice>}
      <Button label={busy ? 'Please wait…' : reset ? 'Save new password' : 'Finish confirmation'} disabled={!navigationReady || busy || (reset && !password)} onPress={submit} />
    </> : <Notice>{problem ?? 'Cloud sign-in is unavailable in this NOVA install. Open the link in the app or browser where you requested it.'}</Notice>}
    <Button label="Back to sign-in" tone="quiet" disabled={!navigationReady || busy}
      onPress={() => { if (navigationReady) router.replace('/email-sign-in'); }} />
  </Screen>;
}
