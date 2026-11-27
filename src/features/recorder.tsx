import { CameraView, useCameraPermissions, useMicrophonePermissions } from 'expo-camera';
import { useIsFocused } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { AppState } from 'react-native';
import { useClock } from '@/nova/reminders';
import { Button, Card, Copy, Notice, Row } from '@/nova/ui';
import type { CaptureDraft } from './capture-screen';

export function Recorder({ onCapture, openLibrary }: { onCapture: (value: CaptureDraft) => void; openLibrary: () => void }) {
  const [permission, requestPermission] = useCameraPermissions();
  const [mic, requestMic] = useMicrophonePermissions();
  const [mode, setMode] = useState<'photo' | 'video' | 'audio'>('photo');
  const [facing, setFacing] = useState<'front' | 'back'>('back');
  const [ready, setReady] = useState(false);
  const [busy, setBusy] = useState(false);
  const [started, setStarted] = useState<number>();
  const [error, setError] = useState('');
  const camera = useRef<CameraView>(null);
  const focused = useIsFocused();
  const now = useClock();

  useEffect(() => {
    if (!started) return;
    const subscription = AppState.addEventListener('change', state => {
      if (state !== 'active') camera.current?.stopRecording();
    });
    return () => subscription.remove();
  }, [started]);

  async function capture() {
    if (!camera.current || !ready || busy) return;
    setBusy(true); setError('');
    try {
      if (mode === 'photo') {
        const photo = await camera.current.takePictureAsync({ quality: 0.85 });
        if (!photo) throw new Error('No photo was captured.');
        onCapture({ uri: photo.uri, kind: 'photo', extension: 'jpg' });
      } else {
        setStarted(Date.now());
        const video = await camera.current.recordAsync({ maxDuration: 180 });
        if (!video) throw new Error('No video was captured.');
        onCapture({ uri: video.uri, kind: 'video', extension: video.uri.split('.').at(-1) === 'mov' ? 'mov' : 'mp4' });
      }
    } catch { setError('Capture could not be completed. Try again.'); }
    finally { setBusy(false); setStarted(undefined); }
  }

  return <>
    <Row>{(['photo', 'video', 'audio'] as const).map(item => <Button key={item}
      label={item[0].toUpperCase() + item.slice(1)} tone={mode === item ? 'primary' : 'quiet'}
      selected={mode === item} disabled={busy} onPress={() => {
        if (item !== mode) { setReady(false); setMode(item); setError(''); }
      }} />)}
      <Button label="Private library" tone="quiet" disabled={busy} onPress={openLibrary} />
    </Row>
    {mode === 'audio' ? <Card><Copy>Standalone audio recording requires a native audio module. Audio recording is available in supported browsers.</Copy></Card>
      : permission?.granted ? <>
        {focused && <CameraView key={mode + facing} ref={camera} facing={facing}
          mode={mode === 'photo' ? 'picture' : 'video'} mute={!mic?.granted}
          style={{ minHeight: 320, borderRadius: 18, overflow: 'hidden' }}
          onCameraReady={() => setReady(true)} onMountError={() => setError('Camera preview could not start.')} />}
        {started !== undefined && <Notice>Recording · {Math.max(0, Math.floor((now - started) / 1000))} seconds</Notice>}
        <Row><Button label="Flip camera" tone="quiet" disabled={busy} onPress={() => { setReady(false); setFacing(facing === 'back' ? 'front' : 'back'); }} />
          {mode === 'video' && !mic?.granted && <Button label="Enable video sound" tone="quiet" disabled={busy} onPress={async () => {
            try { if (!(await requestMic()).granted) setError('Microphone permission denied. You can still record silent video.'); }
            catch { setError('Microphone permission could not be requested.'); }
          }} />}
          <Button label={mode === 'photo' ? 'Take photo' : started !== undefined ? 'Stop recording' : 'Record video'}
            disabled={!ready || (busy && started === undefined)} onPress={started === undefined ? capture : () => camera.current?.stopRecording()} />
        </Row>
      </> : <Card><Copy>{permission ? 'Allow camera access to take a photo or record video.' : 'Checking camera permission…'}</Copy>
        {permission && <Button label="Allow camera" onPress={async () => {
          try { if (!(await requestPermission()).granted) setError('Camera permission denied. You can change access in device settings.'); }
          catch { setError('Camera permission could not be requested.'); }
        }} />}
      </Card>}
    {!!error && <Notice>{error}</Notice>}
  </>;
}
