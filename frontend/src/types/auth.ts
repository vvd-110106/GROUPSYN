export type UserRole = 'USER' | 'ADMIN';
export type ThemePreference = 'LIGHT' | 'DARK' | 'SYSTEM';

export interface AuthUser {
  id: number;
  email: string;
  fullName: string;
  role: UserRole;
  timezone: string;
  themePreference?: ThemePreference;
}

export interface AuthResponse {
  accessToken: string;
  user: AuthUser;
}
