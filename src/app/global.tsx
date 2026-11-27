import { Redirect } from 'expo-router';

export default function GlobalScreen() {
  return <Redirect href={{ pathname: '/modes', params: { mode: 'global' } }} />;
}
