import type { AuthTokenResponse, AuthUser } from '@dealership/types';
import { create } from 'zustand';

type SessionStatus = 'unknown' | 'authenticated' | 'anonymous';

interface AuthState {
  /** Kept in memory only. The httpOnly refresh cookie restores it after a reload. */
  accessToken: string | null;
  user: AuthUser | null;
  status: SessionStatus;
  setSession: (session: AuthTokenResponse) => void;
  clear: () => void;
}

export const useAuthStore = create<AuthState>((set) => ({
  accessToken: null,
  user: null,
  status: 'unknown',
  setSession: ({ accessToken, user }) => set({ accessToken, user, status: 'authenticated' }),
  clear: () => set({ accessToken: null, user: null, status: 'anonymous' }),
}));
