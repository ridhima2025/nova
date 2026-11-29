import * as Notifications from 'expo-notifications';
import { AndroidImportance, AndroidNotificationVisibility } from 'expo-notifications';
import Constants from 'expo-constants';
import { Platform } from 'react-native';

export async function registerEmergencyPush() {
  const projectId = process.env.EXPO_PUBLIC_EAS_PROJECT_ID ||
    Constants.easConfig?.projectId || Constants.expoConfig?.extra?.eas?.projectId;
  if (!projectId) throw new Error('Configure the free Expo push project ID and rebuild NOVA.');
  if (Platform.OS === 'android') {
    await Notifications.setNotificationChannelAsync('nova-cloud-alerts', {
      name: 'Private emergency safety updates', importance: AndroidImportance.HIGH,
      lockscreenVisibility: AndroidNotificationVisibility.PRIVATE,
    });
  }
  if (!(await Notifications.requestPermissionsAsync()).granted) throw new Error('Allow device notifications in settings first.');
  return (await Notifications.getExpoPushTokenAsync({ projectId })).data;
}
