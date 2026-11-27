import { Redirect } from 'expo-router';

export default function LocalScreen() {
  return <Redirect href={{ pathname: '/modes', params: { mode: 'local' } }} />;
}
