import { Platform } from 'react-native';
import * as SecureStore from 'expo-secure-store';

const ACCESS_TOKEN_KEY = 'cmms_access_token';
const THEME_MODE_KEY = 'cmms_theme_mode';

const isWeb = Platform.OS === 'web';

/**
 * Platform-adaptive token storage:
 * - On Mobile (iOS / Android): Uses hardware-backed encrypted SecureStore (Keychain / Keystore).
 * - On Web (Browser Preview): Gracefully falls back to browser storage.
 */
export async function saveAccessToken(token: string): Promise<void> {
  if (isWeb) {
    try {
      if (typeof window !== 'undefined' && window.localStorage) {
        window.localStorage.setItem(ACCESS_TOKEN_KEY, token);
      }
    } catch {}
    return;
  }
  await SecureStore.setItemAsync(ACCESS_TOKEN_KEY, token);
}

export async function getAccessToken(): Promise<string | null> {
  if (isWeb) {
    try {
      if (typeof window !== 'undefined' && window.localStorage) {
        return window.localStorage.getItem(ACCESS_TOKEN_KEY);
      }
    } catch {
      return null;
    }
    return null;
  }
  try {
    return await SecureStore.getItemAsync(ACCESS_TOKEN_KEY);
  } catch {
    return null;
  }
}

export async function clearAuthTokens(): Promise<void> {
  if (isWeb) {
    try {
      if (typeof window !== 'undefined' && window.localStorage) {
        window.localStorage.removeItem(ACCESS_TOKEN_KEY);
      }
    } catch {}
    return;
  }
  try {
    await SecureStore.deleteItemAsync(ACCESS_TOKEN_KEY);
  } catch {}
}

export async function saveThemeMode(mode: 'light' | 'dark'): Promise<void> {
  if (isWeb) {
    try {
      if (typeof window !== 'undefined' && window.localStorage) {
        window.localStorage.setItem(THEME_MODE_KEY, mode);
      }
    } catch {}
    return;
  }
  try {
    await SecureStore.setItemAsync(THEME_MODE_KEY, mode);
  } catch {}
}

export async function getThemeMode(): Promise<'light' | 'dark' | null> {
  if (isWeb) {
    try {
      if (typeof window !== 'undefined' && window.localStorage) {
        const val = window.localStorage.getItem(THEME_MODE_KEY);
        return val === 'dark' || val === 'light' ? val : null;
      }
    } catch {
      return null;
    }
    return null;
  }
  try {
    const val = await SecureStore.getItemAsync(THEME_MODE_KEY);
    return val === 'dark' || val === 'light' ? val : null;
  } catch {
    return null;
  }
}
