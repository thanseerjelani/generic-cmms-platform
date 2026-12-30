import { apiClient } from '../../../lib/api/client';
import type {
  PmCalendarFilterParams,
  PmCalendarResponse,
} from '../types/pm.types';

export const pmApi = {
  getCalendar: async (
    params: PmCalendarFilterParams,
    signal?: AbortSignal
  ): Promise<PmCalendarResponse> => {
    const query = new URLSearchParams();
    query.set('from_at', params.from_at);
    query.set('to_at', params.to_at);
    if (params.interval_unit) {
      query.set('interval_unit', params.interval_unit);
    }
    query.set('page', String(params.page ?? 1));
    query.set('page_size', String(params.page_size ?? 500));

    const response = await apiClient.get<PmCalendarResponse>(
      `/pm/calendar?${query.toString()}`,
      { signal }
    );
    return response.data;
  },
};
