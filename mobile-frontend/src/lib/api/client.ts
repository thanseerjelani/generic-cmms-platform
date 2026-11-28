import axios from 'axios';
import { getAccessToken } from '../storage/secure-store';

/**
 * Backend base URL configuration:
 * Uses EXPO_PUBLIC_API_URL or defaults to your local computer's Wi-Fi IP address
 * so that physical mobile devices on the same Wi-Fi can reach the backend.
 */
export const API_BASE_URL =
  process.env.EXPO_PUBLIC_API_URL || 'http://192.168.137.124:8000/api/v1';

const timeoutMs = Number(process.env.EXPO_PUBLIC_API_TIMEOUT) || 15000;

export const apiClient = axios.create({
  baseURL: API_BASE_URL,
  timeout: timeoutMs,
  headers: {
    'Content-Type': 'application/json',
    'X-Client-Type': 'mobile',
  },
});

// Request interceptor to attach Bearer access token from SecureStore
apiClient.interceptors.request.use(
  async (config) => {
    try {
      const token = await getAccessToken();
      if (token) {
        config.headers.Authorization = `Bearer ${token}`;
      }
    } catch {
      // In case SecureStore access fails, proceed without token
    }
    return config;
  },
  (error) => Promise.reject(error)
);
