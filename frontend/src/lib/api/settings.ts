import type { AdminSettingsResponse, AutoDeleteMode, StudioSettingsDTO } from '@shared/types';
import { apiFetch } from './client';

export interface StudioSettingsPatch {
  autoDeleteEnabled?: boolean;
  autoDeleteDays?: number;
  autoDeleteMode?: AutoDeleteMode;
  storageQuotaGb?: number;
}

export interface CleanupResult {
  processedGalleries: number;
  deletedObjectsCount: number;
  lastCleanupAt?: string;
}

export async function getSettings(): Promise<AdminSettingsResponse> {
  return apiFetch<AdminSettingsResponse>('/api/admin/settings');
}

export async function patchSettings(payload: StudioSettingsPatch): Promise<StudioSettingsDTO> {
  const res = await apiFetch<{ settings: StudioSettingsDTO }>('/api/admin/settings', {
    method: 'PATCH',
    body: JSON.stringify(payload),
  });

  return res.settings;
}

export async function runCleanup(): Promise<CleanupResult> {
  return apiFetch<CleanupResult>('/api/admin/settings/run-cleanup', { method: 'POST' });
}
