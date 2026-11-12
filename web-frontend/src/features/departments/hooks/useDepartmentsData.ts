import { useCallback, useEffect, useRef, useState } from 'react';

import { departmentsApi } from '@/lib/api/departments.api';
import type { Department } from '@/types/api';

export interface UseDepartmentsDataReturn {
  departments: Department[];
  isLoading: boolean;
  error: string | null;
  setError: React.Dispatch<React.SetStateAction<string | null>>;
  loadDepartments: () => Promise<void>;
}

export function useDepartmentsData(): UseDepartmentsDataReturn {
  const [departments, setDepartments] = useState<Department[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Request sequence generation counter to discard stale out-of-order network responses
  const reqSeqRef = useRef(0);

  const loadDepartments = useCallback(async () => {
    const seq = ++reqSeqRef.current;
    setIsLoading(true);
    try {
      const data = await departmentsApi.listDepartments();
      if (seq === reqSeqRef.current) {
        setDepartments(data);
      }
    } catch {
      if (seq === reqSeqRef.current) {
        setError('Unable to load organizational departments.');
      }
    } finally {
      if (seq === reqSeqRef.current) {
        setIsLoading(false);
      }
    }
  }, []);

  useEffect(() => {
    void loadDepartments();
    return () => {
      reqSeqRef.current += 1;
    };
  }, [loadDepartments]);

  return {
    departments,
    isLoading,
    error,
    setError,
    loadDepartments,
  };
}

