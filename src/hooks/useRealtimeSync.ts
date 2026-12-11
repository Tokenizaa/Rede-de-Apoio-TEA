import { useEffect, useState } from 'react';

export interface RealtimeSyncState {
  connected: boolean;
  isOnline: boolean;
}

/**
 * Tracks real-time Firestore synchronization readiness using browser connectivity
 * and authenticated listener state, without opening any custom WebSocket (/ws).
 */
export function useRealtimeSync(enabled: boolean): RealtimeSyncState {
  const [isOnline, setIsOnline] = useState<boolean>(() =>
    typeof navigator !== 'undefined' ? navigator.onLine : true,
  );

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const handleOnline = () => setIsOnline(true);
    const handleOffline = () => setIsOnline(false);

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    setIsOnline(navigator.onLine);

    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

  return {
    connected: Boolean(enabled && isOnline),
    isOnline,
  };
}
