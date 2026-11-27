import { createElement, useEffect, useRef, useState } from 'react';
import { Button, Card, Copy, Notice, Row } from '@/nova/ui';
import { useClock } from '@/nova/reminders';
import type { CaptureDraft } from './capture-screen';

export function Recorder({ onCapture, openLibrary }: { onCapture: (value: CaptureDraft) => void; openLibrary: () => void }) {
  const [mode, setMode] = useState<'photo' | 'video' | 'audio'>('photo');
  const [facing, setFacing] = useState<'user' | 'environment'>('environment');
  const [videoSound, setVideoSound] = useState(true);
  const [stream, setStream] = useState<MediaStream>();
  const [starting, setStarting] = useState(false);
  const [started, setStarted] = useState<number>();
  const [error, setError] = useState('');
  const video = useRef<HTMLVideoElement>(null);
  const recorder = useRef<MediaRecorder | null>(null);
  const active = useRef(true);
  const now = useClock();

  useEffect(() => { active.current = true; return () => { active.current = false; }; }, []);
  useEffect(() => {
    if (video.current && stream) video.current.srcObject = stream;
    return () => { stream?.getTracks().forEach(track => track.stop()); };
  }, [stream]);
  useEffect(() => {
    if (started !== undefined && now - started >= 180_000 && recorder.current?.state === 'recording') recorder.current.stop();
  }, [now, started]);

  useEffect(() => {
    if (!stream) return;
    const release = () => {
      if (!document.hidden) return;
      if (recorder.current?.state === 'recording') recorder.current.stop();
      setStream(undefined);
    };
    document.addEventListener('visibilitychange', release);
    return () => document.removeEventListener('visibilitychange', release);
  }, [stream]);

  async function enable() {
    setStarting(true); setError('');
    try {
      if (!navigator.mediaDevices?.getUserMedia) throw new Error('Camera and microphone are unavailable in this browser context.');
      const opened = await navigator.mediaDevices.getUserMedia({
        video: mode === 'audio' ? false : { facingMode: { ideal: facing } }, audio: mode === 'audio' || (mode === 'video' && videoSound),
      });
      if (active.current) setStream(opened);
      else opened.getTracks().forEach(track => track.stop());
    } catch (failure) {
      if (active.current) setError(failure instanceof Error && failure.name === 'NotAllowedError'
        ? 'Camera or microphone permission was denied.' : 'Media access is unavailable. Check browser permissions and use a secure connection.');
    } finally { if (active.current) setStarting(false); }
  }

  function capture() {
    if (!stream) return;
    setError('');
    if (mode === 'photo') {
      const preview = video.current;
      const canvas = document.createElement('canvas');
      if (!preview?.videoWidth || !preview.videoHeight) { setError('Wait until the camera preview is ready.'); return; }
      canvas.width = preview.videoWidth;
      canvas.height = preview.videoHeight;
      const context = canvas.getContext('2d');
      if (!context) { setError('Photo capture is unavailable.'); return; }
      context.drawImage(preview, 0, 0);
      onCapture({ uri: canvas.toDataURL('image/jpeg', 0.85), kind: 'photo', extension: 'jpg' });
      return;
    }
    try {
      if (typeof MediaRecorder === 'undefined') throw new Error('Recording is unavailable.');
      const recording = new MediaRecorder(stream);
      const chunks: Blob[] = [];
      recorder.current = recording;
      recording.ondataavailable = event => { if (event.data.size) chunks.push(event.data); };
      recording.onerror = () => {
        if (active.current) { setStarted(undefined); setError('The browser could not finish recording.'); }
      };
      recording.onstop = () => {
        if (!active.current) return;
        setStarted(undefined);
        if (!chunks.length) { setError('No media was recorded.'); return; }
        const mime = chunks[0].type || recording.mimeType;
        const extension = mime.includes('mp4') ? (mode === 'audio' ? 'm4a' : 'mp4') : mime.includes('ogg') ? 'ogg' : 'webm';
        onCapture({ uri: URL.createObjectURL(new Blob(chunks, { type: mime })), kind: mode, extension });
      };
      recording.start();
      setStarted(Date.now());
    } catch { recorder.current = null; setError('Recording could not start in this browser.'); }
  }

  const recording = started !== undefined;
  return <>
    <Row>{(['photo', 'video', 'audio'] as const).map(item => <Button key={item}
      label={item[0].toUpperCase() + item.slice(1)} tone={mode === item ? 'primary' : 'quiet'}
      selected={mode === item} disabled={recording || starting} onPress={() => {
        if (item !== mode) { setStream(undefined); setMode(item); setError(''); }
      }} />)}
      <Button label="Private library" tone="quiet" disabled={recording || starting} onPress={openLibrary} />
    </Row>
    {stream && mode !== 'audio' && createElement('video', {
      ref: video, autoPlay: true, muted: true, playsInline: true, 'aria-label': 'Camera preview',
      style: { width: '100%', minHeight: 180, maxHeight: 380, borderRadius: 18, backgroundColor: '#211827' },
    })}
    {recording && <Notice>Recording · {Math.max(0, Math.floor((now - started) / 1000))} seconds</Notice>}
    {stream ? <Row>
      <Button label={recording ? 'Stop recording' : mode === 'photo' ? 'Take photo' : 'Record ' + mode}
        onPress={recording ? () => { if (recorder.current?.state === 'recording') recorder.current.stop(); } : capture} />
      {mode !== 'audio' && <Button label="Flip camera" tone="quiet" disabled={recording}
        onPress={() => { setStream(undefined); setFacing(facing === 'user' ? 'environment' : 'user'); }} />}
    </Row> : <Card><Copy>{mode === 'audio' ? 'Allow microphone access to record audio.' : 'Allow camera access to preview your shot.'}</Copy>
      {mode === 'video' && <Button label={videoSound ? 'Video sound on' : 'Record silent video'}
        selected={videoSound} tone="quiet" disabled={starting} onPress={() => setVideoSound(!videoSound)} />}
      <Button disabled={starting} label={starting ? 'Waiting for permission…' : mode === 'audio' ? 'Enable microphone' : 'Enable camera'} onPress={enable} />
    </Card>}
    {!!error && <Notice>{error}</Notice>}
  </>;
}
