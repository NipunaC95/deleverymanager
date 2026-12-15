import type { AdminRecord } from '@shared/types';
import { apiFetch } from './client';

export interface AuthConfigResponse {
  cognitoConfigured: boolean;
  googleConfigured: boolean;
  redirectUri: string;
}

/** Current admin identity from the Cognito JWT claims (404/401 → ApiError). */
export async function getMe(): Promise<AdminRecord> {
  const res = await apiFetch<{ admin: AdminRecord }>('/api/admin/me');

  return res.admin;
}

export async function logoutAdmin(): Promise<void> {
  await apiFetch('/api/admin/logout', { method: 'POST' });
}

export async function getAuthConfig(): Promise<AuthConfigResponse> {
  return apiFetch<AuthConfigResponse>('/api/admin/auth/config');
}
