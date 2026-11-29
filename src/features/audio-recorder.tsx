import {
  RecordingPresets, requestRecordingPermissionsAsync, setAudioModeAsync, useAudioRecorder, useAudioRecorderState,
} from 'expo-audio';
import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState } from 'react-native';
import { discardCapture } from '@/nova/storage';
import { Button, Card, Copy, Heading, Notice } from '@/nova/ui';
import type { CaptureDraft } from './capture-screen';

export function AudioRecorder({ onCapture, onBusy, maxSeconds = 180 }: { onCapture: (draft: CaptureDraft) => void; onBusy: (busy: boolean) => void; maxSeconds?: number }) {
  const recorder = useAudioRecorder(RecordingPresets.HIGH_QUALITY);
  const state = useAudioRecorderState(recorder);
  const [busy, setBusy] = useState(false);
  const [recording, setRecording] = useState(false);
  const [error, setError] = useState('');
  const phase = useRef<'idle' | 'starting' | 'recording' | 'stopping'>('idle');
  const mounted = useRef(true);

  const stop = useCallback(async () => {
    if (phase.current !== 'recording') return;
    phase.current = 'stopping'; setBusy(true);
    try {
      await recorder.stop();
      const uri = recorder.uri;
      if (!uri) throw new Error('The recorder did not return an audio file.');
      if (mounted.current) onCapture({ uri, kind: 'audio', extension: 'm4a' });
      else discardCapture(uri);
    } catch (failure) {
      if (mounted.current) setError(failure instanceof Error ? failure.message : 'Could not finish recording.');
    } finally {
      phase.current = 'idle';
      await setAudioModeAsync({ allowsRecording: false }).catch(() => {});
      if (mounted.current) { setRecording(false); setBusy(false); onBusy(false); }
    }
  }, [onBusy, onCapture, recorder]);

  async function start() {
    if (phase.current !== 'idle') return;
    phase.current = 'starting'; setBusy(true); onBusy(true); setError('');
    try {
      if (!(await requestRecordingPermissionsAsync()).granted) throw new Error('Microphone permission was denied.');
      if (!mounted.current || AppState.currentState !== 'active') throw new Error('Return to NOVA to record.');
      await setAudioModeAsync({ allowsRecording: true, allowsBackgroundRecording: false, playsInSilentMode: true });
      await recorder.prepareToRecordAsync();
      if (!mounted.current || AppState.currentState !== 'active') {
        await recorder.stop().catch(() => {});
        if (recorder.uri) discardCapture(recorder.uri);
        throw new Error('Return to NOVA to record.');
      }
      recorder.record();
      phase.current = 'recording';
      setRecording(true);
    } catch (failure) {
      phase.current = 'idle';
      await setAudioModeAsync({ allowsRecording: false }).catch(() => {});
      if (mounted.current) {
        setError(failure instanceof Error ? failure.message : 'Audio recording could not start.');
        onBusy(false);
      }
    } finally { if (mounted.current) setBusy(false); }
  }

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      if (phase.current === 'recording') {
        phase.current = 'stopping';
        void recorder.stop().then(() => { if (recorder.uri) discardCapture(recorder.uri); }).catch(() => {})
          .finally(() => { void setAudioModeAsync({ allowsRecording: false }).catch(() => {}); });
      }
    };
  }, [recorder]);

  useEffect(() => {
    const listener = AppState.addEventListener('change', app => { if (app !== 'active') void stop(); });
    return () => listener.remove();
  }, [stop]);

  useEffect(() => {
    if (recording && state.durationMillis >= maxSeconds * 1000) void stop();
  }, [recording, state.durationMillis, maxSeconds, stop]);

  return <Card>
    <Heading>Audio recording</Heading>
    <Copy>Microphone access is requested when recording starts.</Copy>
    {recording && <Notice>{'Recording · ' + Math.floor(state.durationMillis / 1000) + ' seconds'}</Notice>}
    {!!error && <Notice>{error}</Notice>}
    <Button label={busy ? 'Working…' : recording ? 'Stop audio recording' : 'Record audio'}
      disabled={busy} onPress={recording ? stop : start} />
  </Card>;
}
