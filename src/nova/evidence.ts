import * as Sharing from 'expo-sharing';
import { mediaUri } from './storage';

export async function exportEvidence(file: string) {
  if (!await Sharing.isAvailableAsync()) throw new Error('Sharing is unavailable in this build.');
  await Sharing.shareAsync(await mediaUri(file), { dialogTitle: 'Export private evidence' });
}
