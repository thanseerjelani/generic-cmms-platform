import { Redirect } from 'expo-router';

// TODO: Redirect based on the authenticated session/onboarding state.
export default function IndexRoute() {
  return <Redirect href="/(auth)/login" />;
}
