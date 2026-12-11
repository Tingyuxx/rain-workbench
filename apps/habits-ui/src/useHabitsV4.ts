import { useCallback, useEffect, useRef, useState } from 'react';
import { invoke } from './rpc';
import type { HabitsTodayState } from './v4-types';
import { errorMessage } from './utils';

export function useHabitsV4() {
  const [state, setState] = useState<HabitsTodayState | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const seqRef = useRef(0);

  const reload = useCallback(async (): Promise<HabitsTodayState | null> => {
    const seq = seqRef.current + 1;
    seqRef.current = seq;
    try {
      const next = await invoke<HabitsTodayState>('habits.state');
      if (seq !== seqRef.current) return null;
      setState(next);
      setError('');
      return next;
    } catch (loadError) {
      if (seq !== seqRef.current) return null;
      setError(errorMessage(loadError));
      return null;
    } finally {
      if (seq === seqRef.current) setLoading(false);
    }
  }, []);

  useEffect(() => {
    void reload();
  }, [reload]);

  return { state, loading, error, reload, setError };
}
