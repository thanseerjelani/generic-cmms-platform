import { useCallback, useEffect, useRef, useState } from 'react';

import { shiftsApi } from '@/lib/api/shifts.api';
import type { Shift } from '@/types/api';

export interface UseShiftsDataReturn {
  shifts: Shift[];
  isLoading: boolean;
  error: string | null;
  setError: React.Dispatch<React.SetStateAction<string | null>>;
  loadShifts: () => Promise<void>;
}

export function useShiftsData(): UseShiftsDataReturn {
  const [shifts, setShifts] = useState<Shift[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Request sequence generation counter to discard stale out-of-order network responses
  const reqSeqRef = useRef(0);

  const loadShifts = useCallback(async () => {
    const seq = ++reqSeqRef.current;
    setIsLoading(true);
    try {
      const data = await shiftsApi.listShifts();
      if (seq === reqSeqRef.current) {
        setShifts(data);
      }
    } catch {
      if (seq === reqSeqRef.current) {
        setError('Unable to load operational shifts.');
      }
    } finally {
      if (seq === reqSeqRef.current) {
        setIsLoading(false);
      }
    }
  }, []);

  useEffect(() => {
    void loadShifts();
    return () => {
      reqSeqRef.current += 1;
    };
  }, [loadShifts]);

  return {
    shifts,
    isLoading,
    error,
    setError,
    loadShifts,
  };
}

