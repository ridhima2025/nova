import * as Crypto from 'expo-crypto';
import Constants, { ExecutionEnvironment } from 'expo-constants';
import { Platform } from 'react-native';
import { sessionVault } from './session-vault';

export type EmailFlow = 'confirm-email' | 'reset-password';

function emailRedirect(flow: EmailFlow) {
  if (Platform.OS === 'web') return new URL('/' + flow, window.location.origin).href;
  if (flow === 'reset-password' && Constants.executionEnvironment === ExecutionEnvironment.StoreClient) {
    throw new Error('Email links need an installed NOVA build or NOVA web. Open this screen there and request a new link.');
  }
  return 'nova://' + flow;
}

export function emailCallbackParams(params: { code?: string; error?: string; error_code?: string; '#'?: string }) {
  const fragment = new URLSearchParams(typeof params['#'] === 'string' ? params['#'] : '');
  const errorCode = params.error_code ?? fragment.get('error_code');
  if (errorCode === 'otp_expired' || errorCode === 'flow_state_expired') {
    return { problem: 'This email link has expired or was already used. Request a new link.' };
  }
  if (params.error || errorCode || fragment.has('error')) {
    return { problem: 'Supabase could not verify this email link. Request a new link and open it in the same app or browser.' };
  }
  if (typeof params.code !== 'string' || !/^[\w-]{1,512}$/.test(params.code)) {
    return { problem: 'This link is missing its verification code. Request a new link from NOVA and open the full email link.' };
  }
  return { code: params.code };
}

function verifierVault(flow: EmailFlow) {
  const vault = sessionVault((process.env.EXPO_PUBLIC_SUPABASE_URL ?? '').replace(/\/$/, '') + '.' + flow);
  if (!vault) throw new Error('Open this screen in the app or in a browser to continue.');
  return vault;
}

export async function prepareEmailLink(flow: EmailFlow) {
  const redirect = emailRedirect(flow);
  const bytes = await Crypto.getRandomBytesAsync(32);
  const verifier = Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join('');
  const digest = await Crypto.digestStringAsync(Crypto.CryptoDigestAlgorithm.SHA256, verifier, {
    encoding: Crypto.CryptoEncoding.BASE64,
  });
  const challenge = digest.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  await verifierVault(flow).write(verifier);
  return { redirect, challenge };
}

export async function readEmailVerifier(flow: EmailFlow) {
  const verifier = await verifierVault(flow).read();
  if (!verifier || !/^[a-f0-9]{64}$/.test(verifier)) {
    throw new Error('Open the latest email link on the device and in the app or browser where you requested it.');
  }
  return verifier;
}

export function clearEmailVerifier(flow: EmailFlow) {
  return verifierVault(flow).clear();
}
