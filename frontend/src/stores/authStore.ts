import { create } from 'zustand';
import type { AuthUser } from '@/types/auth';

const STORAGE_KEY = 'groupsync_auth_session';

interface StoredSession {
  user: AuthUser;
  accessToken: string;
}

function readStoredSession(): StoredSession | null {
  try {
    const raw = window.sessionStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as StoredSession;
    return parsed?.user && parsed?.accessToken ? parsed : null;
  } catch {
    return null;
  }
}

interface AuthState {
  user: AuthUser | null;
  accessToken: string | null;
  isAuthenticated: boolean;
  setSession: (user: AuthUser, accessToken: string) => void;
  clearSession: () => void;
}

const initial = typeof window !== 'undefined' ? readStoredSession() : null;

export const useAuthStore = create<AuthState>((set) => ({
  user: initial?.user ?? null,
  accessToken: initial?.accessToken ?? null,
  isAuthenticated: Boolean(initial),
  setSession: (user, accessToken) => {
    try {
      window.sessionStorage.setItem(STORAGE_KEY, JSON.stringify({ user, accessToken }));
    } catch {
      // Bỏ qua nếu trình duyệt chặn sessionStorage.
    }
    set({
      user,
      accessToken,
      isAuthenticated: true,
    });
  },
  clearSession: () => {
    try {
      window.sessionStorage.removeItem(STORAGE_KEY);
    } catch {
      // Bỏ qua nếu trình duyệt chặn sessionStorage.
    }
    set({
      user: null,
      accessToken: null,
      isAuthenticated: false,
    });
  },
}));
