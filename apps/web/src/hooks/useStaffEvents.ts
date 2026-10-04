'use client';

import type { StaffServerEvent } from '@dealership/types';
import { useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { refreshSession } from '@/lib/api-client';
import { useAuthStore } from '@/lib/auth-store';

const RECONNECT_MS = [1_000, 3_000, 10_000, 30_000];
/** While the live connection is down, lists and transcripts poll this often. */
export const FALLBACK_POLL_MS = 5_000;

/**
 * Live conversation updates (`/staff/ws`, through the web app's /api proxy). Each
 * event refreshes the conversation queries. The server closes the socket when the
 * access token expires; we refresh the session and reconnect. Returns whether the
 * live connection is up, so pages can poll instead while it isn't.
 */
export function useStaffEvents(): boolean {
  const queryClient = useQueryClient();
  const [live, setLive] = useState(false);

  useEffect(() => {
    let socket: WebSocket | undefined;
    let attempt = 0;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let stopped = false;

    const refresh = () =>
      void queryClient.invalidateQueries({
        predicate: ({ queryKey: [key] }) =>
          typeof key === 'string' && key.startsWith('/conversations'),
      });

    const connect = () => {
      const token = useAuthStore.getState().accessToken;
      if (!token || stopped) return;
      const url = `${window.location.origin.replace(/^http/, 'ws')}/api/staff/ws`;
      socket = new WebSocket(url);
      socket.onopen = () => socket?.send(JSON.stringify({ event: 'auth', data: { token } }));
      socket.onmessage = (raw) => {
        const message = JSON.parse(String(raw.data)) as StaffServerEvent;
        if (message.event === 'ready') {
          attempt = 0;
          setLive(true);
          refresh();
        } else if (message.event !== 'error') refresh();
      };
      socket.onclose = async (event) => {
        setLive(false);
        if (stopped) return;
        // 4401: the token expired or was rejected; get a new one before reconnecting.
        if (event.code === 4401 && !(await refreshSession())) return;
        timer = setTimeout(connect, RECONNECT_MS[Math.min(attempt++, RECONNECT_MS.length - 1)]);
      };
    };

    connect();
    return () => {
      stopped = true;
      clearTimeout(timer);
      socket?.close();
    };
  }, [queryClient]);

  return live;
}
