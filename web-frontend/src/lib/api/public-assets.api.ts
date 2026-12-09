/**
 * Unauthenticated public Asset QR scan API.
 */

import axios from 'axios';

const API_BASE_URL = import.meta.env.VITE_API_BASE_URL ?? '/api/v1';

/** Dedicated client — no auth interceptors / refresh loops on public routes. */
const publicClient = axios.create({
  baseURL: API_BASE_URL,
  timeout: 15_000,
  headers: { 'Content-Type': 'application/json' },
});

export interface PublicAsset {
  id: string;
  asset_code: string;
  name: string;
  description: string | null;
  status: string;
  asset_level: string;
  criticality_rating: string | null;
  manufacturer: string | null;
  model: string | null;
  serial_number: string | null;
  category: { name: string } | null;
  location: { location_code: string; name: string } | null;
  scan_url: string;
}

export const publicAssetsApi = {
  /**
   * GET /api/v1/public/assets/{asset_code}
   */
  getByCode: async (assetCode: string, signal?: AbortSignal): Promise<PublicAsset> => {
    const res = await publicClient.get<PublicAsset>(
      `/public/assets/${encodeURIComponent(assetCode)}`,
      { signal }
    );
    return res.data;
  },
};
