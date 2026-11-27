
import { CameraView, useCameraPermissions } from 'expo-camera';
import { useRef, useState } from 'react';
import {
    Alert,
    Pressable,
    StyleSheet,
    Text,
    View,
} from 'react-native';

export default function CaptureScreen() {
  const [permission, requestPermission] = useCameraPermissions();
  const [facing, setFacing] = useState<'back' | 'front'>('back');
  const [recording, setRecording] = useState(false);
  const cameraRef = useRef<CameraView>(null);

  if (!permission) {
    return <View style={styles.container} />;
  }

  if (!permission.granted) {
    return (
      <View style={styles.permission}>
        <Text style={styles.title}>Camera access needed</Text>
        <Text style={styles.subtitle}>
          NOVA needs camera access to capture photos and videos.
        </Text>
        <Pressable style={styles.button} onPress={requestPermission}>
          <Text style={styles.buttonText}>Allow camera</Text>
        </Pressable>
      </View>
    );
  }

  const takePhoto = async () => {
    const photo = await cameraRef.current?.takePictureAsync();
    if (photo) {
      Alert.alert('Photo captured', 'Saved to your app cache: ' + photo.uri);
    }
  };

  const startRecording = async () => {
    if (!cameraRef.current) return;

    try {
      setRecording(true);
      const video = await cameraRef.current.recordAsync();
      if (video) {
        Alert.alert('Video captured', 'Saved to your app cache: ' + video.uri);
      }
    } catch {
      Alert.alert('Recording error', 'Could not record video.');
    } finally {
      setRecording(false);
    }
  };

  const stopRecording = () => {
    cameraRef.current?.stopRecording();
  };

  return (
    <View style={styles.container}>
      <CameraView
        ref={cameraRef}
        style={styles.camera}
        facing={facing}
        mode="video"
      />

      <View style={styles.topBar}>
        <Text style={styles.title}>NOVA Capture</Text>
        <Pressable
          onPress={() =>
            setFacing(current => current === 'back' ? 'front' : 'back')
          }
        >
          <Text style={styles.switchText}>Flip camera</Text>
        </Pressable>
      </View>

      <View style={styles.controls}>
        <Pressable style={styles.photoButton} onPress={takePhoto}>
          <Text style={styles.buttonText}>Take photo</Text>
        </Pressable>

        <Pressable
          style={[styles.recordButton, recording && styles.recording]}
          onPress={recording ? stopRecording : startRecording}
        >
          <Text style={styles.buttonText}>
            {recording ? 'Stop recording' : 'Record video'}
          </Text>
        </Pressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#101820' },
  camera: { flex: 1 },
  topBar: {
    position: 'absolute',
    top: 55,
    left: 20,
    right: 20,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  title: { color: 'white', fontSize: 22, fontWeight: '700' },
  subtitle: { color: '#cccccc', textAlign: 'center', marginVertical: 15 },
  switchText: { color: 'white', fontSize: 15 },
  controls: {
    position: 'absolute',
    bottom: 55,
    left: 20,
    right: 20,
    gap: 14,
  },
  button: {
    backgroundColor: '#D65A65',
    padding: 16,
    borderRadius: 14,
  },
  photoButton: {
    backgroundColor: '#D65A65',
    padding: 18,
    borderRadius: 14,
    alignItems: 'center',
  },
  recordButton: {
    backgroundColor: '#293B4A',
    padding: 18,
    borderRadius: 14,
    alignItems: 'center',
  },
  recording: { backgroundColor: '#A52A35' },
  buttonText: { color: 'white', fontWeight: '700', textAlign: 'center' },
  permission: {
    flex: 1,
    backgroundColor: '#101820',
    justifyContent: 'center',
    padding: 30,
  },
});
