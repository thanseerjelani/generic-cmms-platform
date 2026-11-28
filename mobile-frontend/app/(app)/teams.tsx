import React from 'react';
import { Redirect } from 'expo-router';

export default function TeamsRedirect() {
  return <Redirect href="/(app)/(tabs)/teams" />;
}
