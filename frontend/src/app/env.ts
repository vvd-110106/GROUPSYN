export const env = {
  appName: import.meta.env.VITE_APP_NAME || 'GROUPSYNC',
  apiBaseUrl: import.meta.env.VITE_API_BASE_URL || 'http://localhost:8080/api/v1',
  apiMode: (import.meta.env.VITE_API_MODE || 'mock') as 'mock' | 'real',
  isDev: import.meta.env.DEV,
} as const;
