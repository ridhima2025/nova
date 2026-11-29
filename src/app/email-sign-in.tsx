import { useRootNavigationState, useRouter, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { prepareEmailLink } from '@/nova/cloud/email';
import { useNova } from '@/nova/store';
import { Button, Copy, Field, Notice, Row, Screen } from '@/nova/ui';

export default function EmailSignIn() {
  const router = useRouter();
  const navigationReady = Boolean(useRootNavigationState()?.key);
  const { completed } = useLocalSearchParams<{ completed?: string }>();
  const { cloud } = useNova();
  const [mode, setMode] = useState<'login' | 'register' | 'reset' | 'confirm'>('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [code, setCode] = useState('');
  const blocked = !navigationReady || busy || cloud.status === 'restoring' || cloud.status === 'authenticating';
  const openProfile = () => {
    if (navigationReady) router.dismissTo({ pathname: '/modes', params: { tab: 'profile' } });
  };

  function changeMode(next: typeof mode) {
    setMode(next);
    setPassword('');
    setCode('');
    setMessage('');
  }

  async function submit() {
    const client = cloud.emailClient;
    if (!client || blocked) return;
    const address = email.trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(address)) {
      setMessage('Enter a valid email address.');
      return;
    }
    if (mode === 'register' && password.length < 8) {
      setMessage('Use at least 8 characters for your password.');
      return;
    }
    setBusy(true);
    setMessage('');
    try {
      if (mode === 'confirm') {
        await client.confirmEmailWithCode(address, code);
        changeMode('login');
        setMessage('Email confirmed. Sign in with your password.');
        return;
      }
      if (mode === 'reset') {
        const { redirect, challenge } = await prepareEmailLink('reset-password');
        await client.requestPasswordReset(address, redirect, challenge);
        setMessage('If an account can be recovered, check your email. Open the link in this app or browser.');
        return;
      }
      const signedIn = await cloud.authenticateAccount(async current => {
        if (mode === 'login') return current.signInWithEmail(address, password);
        const { redirect, challenge } = await prepareEmailLink('confirm-email');
        return current.registerEmail(address, password, redirect, challenge);
      });
      setPassword('');
      if (signedIn) openProfile();
      else setMessage('Check your inbox and spam for a confirmation link or code. If the link opens a blank page, return here and choose Enter email code.');
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Could not complete the request. Try again.');
    } finally { setBusy(false); }
  }

  return <Screen title={mode === 'register' ? 'Create account' : mode === 'reset' ? 'Reset password' : mode === 'confirm' ? 'Confirm your email' : 'Sign in'}>
    {completed === 'reset' && <Notice>Password updated. Sign in with your new password.</Notice>}
    {completed === 'confirmed' && <Notice>Email confirmed. You can now sign in.</Notice>}
    {!cloud.configured ? <Notice>{cloud.message ?? 'Cloud sign-in is unavailable. You can continue as a guest.'}</Notice> :
      cloud.userId ? <Copy>You’re already signed in. Manage your account from Profile.</Copy> : <>
        <Row>
          <Button label="Sign in" selected={mode === 'login'} tone={mode === 'login' ? 'primary' : 'quiet'} disabled={blocked} onPress={() => changeMode('login')} />
          <Button label="Create account" selected={mode === 'register'} tone={mode === 'register' ? 'primary' : 'quiet'} disabled={blocked} onPress={() => changeMode('register')} />
        </Row>
        <Field label="Email address" value={email} onChangeText={setEmail} autoCapitalize="none" keyboardType="email-address" autoComplete="email" maxLength={254} editable={!blocked} />
        {(mode === 'login' || mode === 'register') && <Field label="Password" value={password} onChangeText={setPassword} autoCapitalize="none" secureTextEntry
          autoComplete={mode === 'register' ? 'new-password' : 'current-password'} editable={!blocked} />}
        {mode === 'confirm' && <Field label="Email confirmation code" value={code} onChangeText={value => setCode(value.replace(/\D/g, ''))}
          keyboardType="number-pad" autoComplete="one-time-code" maxLength={10} editable={!blocked} />}
        {!!message && <Notice>{message}</Notice>}
        <Button label={busy ? 'Please wait…' : mode === 'reset' ? 'Send reset link' : mode === 'register' ? 'Create email account' : mode === 'confirm' ? 'Verify email code' : 'Sign in with email'}
          disabled={blocked || !email.trim() || (mode === 'confirm' ? code.length < 6 : mode !== 'reset' && !password)} onPress={submit} />
        {(mode === 'login' || mode === 'register') &&
          <Button label="Enter email code" tone="quiet" disabled={blocked} onPress={() => changeMode('confirm')} />}
        {mode === 'login' && <>
          <Button label="Forgot password?" tone="quiet" disabled={blocked} onPress={() => changeMode('reset')} />
          <Button label="Use phone SMS instead" tone="quiet" disabled={blocked}
            onPress={() => { if (!blocked) router.push('/phone-sign-in'); }} />
        </>}
      </>}
    <Button label={cloud.userId ? 'Back to Profile' : 'Continue as guest'} tone="quiet" disabled={!navigationReady || busy}
      onPress={openProfile} />
  </Screen>;
}
