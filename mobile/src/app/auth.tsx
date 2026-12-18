import { Redirect } from 'expo-router';

// O Google devolve a pessoa a temgas://auth; a sessão já foi tratada em lib/google.ts.
export default function VoltaDoLogin() {
  return <Redirect href="/" />;
}
