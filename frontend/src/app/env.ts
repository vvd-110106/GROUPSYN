const DEFAULT_MOCK_PASSTHROUGH =
  'auth,calendar,groups,admin-users,admin-ops,recommendations,itineraries';
const rawPassthrough = import.meta.env.VITE_MOCK_PASSTHROUGH;
const localMode = import.meta.env.DEV && ['development', 'test'].includes(import.meta.env.MODE);
const mockPassthrough =
  rawPassthrough === 'none'
    ? []
    : String(rawPassthrough ?? DEFAULT_MOCK_PASSTHROUGH)
        .split(',')
        .map((name) => name.trim())
        .filter(Boolean);

export const env = {
  appName: import.meta.env.VITE_APP_NAME || 'GROUPSYNC',
  apiBaseUrl: localMode
    ? import.meta.env.VITE_API_BASE_URL || 'http://localhost:8080/api/v1'
    : '/api/v1',
  apiMode: localMode && import.meta.env.VITE_API_MODE !== 'real' ? 'mock' : 'real',
  mockPassthrough,
  contactEmail: String(import.meta.env.VITE_CONTACT_EMAIL ?? '').trim(),
  instagramUrl: String(import.meta.env.VITE_INSTAGRAM_URL ?? '').trim(),
  facebookUrl: String(import.meta.env.VITE_FACEBOOK_URL ?? '').trim(),
  isDev: import.meta.env.DEV,
} as const;
