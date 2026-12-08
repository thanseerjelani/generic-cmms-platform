/**
 * TanStack Query data hook for the Isometric Location Floor view.
 * Queries the authoritative recursive Location tree and scoped non-archived Assets
 * with AbortSignal support.
 */

import { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { assetsApi } from '@/lib/api/assets.api';
import { useLocationTreeQuery } from '@/features/locations/hooks/useLocationTreeQuery';
import { useAuthStore } from '@/store/auth.store';
import { isometricKeys } from '@/features/location-isometric/api/isometric.keys';
import {
  findIsometricLocationNodeById,
  flattenIsometricLocationTree,
} from '@/features/location-isometric/utils/isometric-layout.utils';
import type { AssetListItem } from '@/features/assets/types/asset.types';

const PAGE_SIZE = 200;
const MAX_ASSET_PAGES = 5;

async function fetchAllScopedAssets(
  focusLocationId: string | null,
  signal?: AbortSignal,
): Promise<AssetListItem[]> {
  const firstPage = await assetsApi.listAssets(
    {
      location_id: focusLocationId ?? undefined,
      include_descendant_locations: true,
      is_archived: false,
      page: 1,
      page_size: PAGE_SIZE,
      sort_by: 'name',
      sort_desc: false,
    },
    signal,
  );

  const items = [...firstPage.items];
  const pagesToFetch = Math.min(firstPage.total_pages, MAX_ASSET_PAGES);

  for (let page = 2; page <= pagesToFetch; page += 1) {
    if (signal?.aborted) break;
    const next = await assetsApi.listAssets(
      {
        location_id: focusLocationId ?? undefined,
        include_descendant_locations: true,
        is_archived: false,
        page,
        page_size: PAGE_SIZE,
        sort_by: 'name',
        sort_desc: false,
      },
      signal,
    );
    items.push(...next.items);
  }

  return items;
}

export function useLocationIsometricData(focusLocationId: string | null) {
  const { hasPermission } = useAuthStore();
  const canReadAssets = hasPermission('assets.read');

  const treeQuery = useLocationTreeQuery();

  const assetsQuery = useQuery<AssetListItem[]>({
    queryKey: isometricKeys.assetsScope(focusLocationId),
    queryFn: ({ signal }) => fetchAllScopedAssets(focusLocationId, signal),
    enabled: canReadAssets,
    staleTime: 60_000,
  });

  const locationOptions = useMemo(
    () => flattenIsometricLocationTree(treeQuery.data),
    [treeQuery.data],
  );

  const focusedNode = useMemo(
    () => findIsometricLocationNodeById(treeQuery.data, focusLocationId),
    [treeQuery.data, focusLocationId],
  );

  const refetchAll = async () => {
    await Promise.all([
      treeQuery.refetch(),
      canReadAssets ? assetsQuery.refetch() : Promise.resolve(),
    ]);
  };

  return {
    treeData: treeQuery.data,
    assets: assetsQuery.data ?? [],
    locationOptions,
    focusedNode,
    canReadAssets,
    isLoading: treeQuery.isLoading || (canReadAssets && assetsQuery.isLoading),
    isFetching: treeQuery.isFetching || (canReadAssets && assetsQuery.isFetching),
    isError: treeQuery.isError || (canReadAssets && assetsQuery.isError),
    error: treeQuery.error ?? assetsQuery.error,
    refetchAll,
  };
}
