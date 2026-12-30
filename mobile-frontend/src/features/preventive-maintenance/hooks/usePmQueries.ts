import { keepPreviousData, useQuery } from '@tanstack/react-query';

import { pmApi } from '../api/pm.api';
import { pmKeys } from '../api/pm.keys';
import type { PmCalendarFilterParams } from '../types/pm.types';

export function usePmCalendarQuery(
  params: PmCalendarFilterParams,
  enabled = true
) {
  return useQuery({
    queryKey: pmKeys.calendar(params),
    queryFn: ({ signal }) => pmApi.getCalendar(params, signal),
    enabled,
    staleTime: 60 * 1_000,
    placeholderData: keepPreviousData,
  });
}
