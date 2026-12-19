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
  sessionVersion: number;
  setSession: (user: AuthUser, accessToken: string) => void;
  updateSession: (user: AuthUser, accessToken: string) => void;
  clearSession: () => void;
}

const initial = typeof window !== 'undefined' ? readStoredSession() : null;

function saveSession(user: AuthUser, accessToken: string) {
  try {
    window.sessionStorage.setItem(STORAGE_KEY, JSON.stringify({ user, accessToken }));
  } catch {
    // Vẫn giữ phiên trong bộ nhớ nếu trình duyệt chặn sessionStorage.
  }
  return { user, accessToken, isAuthenticated: true };
}

export const useAuthStore = create<AuthState>((set) => ({
  user: initial?.user ?? null,
  accessToken: initial?.accessToken ?? null,
  isAuthenticated: Boolean(initial),
  sessionVersion: 0,
  setSession: (user, accessToken) =>
    set((state) => ({
      ...saveSession(user, accessToken),
      sessionVersion: state.sessionVersion + 1,
    })),
  updateSession: (user, accessToken) => set(saveSession(user, accessToken)),
  clearSession: () => {
    try {
      window.sessionStorage.removeItem(STORAGE_KEY);
    } catch {
      // Bỏ qua nếu trình duyệt chặn sessionStorage.
    }
    set((state) => ({
      user: null,
      accessToken: null,
      isAuthenticated: false,
      sessionVersion: state.sessionVersion + 1,
    }));
  },
}));
