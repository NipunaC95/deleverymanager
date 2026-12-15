import { createHandler, json, fail } from 'delivery-manager-shared/http';
import { sessionGallery } from 'delivery-manager-shared/clientPortal';
import { listPhotos, listVersions } from 'delivery-manager-shared/db/repository';
import { presignGet } from 'delivery-manager-shared/storage';
import type { FinalDownloadAsset } from '@shared/types';

export const handler = createHandler(async (req) => {
  const slug = req.param('slug');
  const r = await sessionGallery(req, slug);

  if ('error' in r) return fail(r.status, r.error);

  const { session, gallery } = r;

  if (gallery.status !== 'DELIVERED')
    return fail(403, 'Final downloads have not been released yet.');

  if (gallery.downloadPin && !session.pinVerified)
    return fail(403, '4-digit download PIN verification required.');

  const selected = (await listPhotos(gallery.id)).filter((p) => p.isSelected);
  const assets: FinalDownloadAsset[] = [];

  for (const photo of selected) {
    const versions = await listVersions(photo.id);
    const latest = versions[versions.length - 1];

    if (!latest) continue;

    const baseName = photo.originalFilename.replace(/\.[^/.]+$/, '');
    const hiresExt = latest.finalHiresS3Key?.split('.').pop()?.toLowerCase() || 'jpg';
    const webExt = latest.finalWebS3Key?.split('.').pop()?.toLowerCase() || 'webp';
    const [hiresUrl, webUrl] = await Promise.all([
      latest.finalHiresS3Key
        ? presignGet(latest.finalHiresS3Key, {
            ttlSeconds: 1800,
            downloadFilename: `${baseName}-hires.${hiresExt}`,
          }).catch(() => null)
        : null,
      latest.finalWebS3Key
        ? presignGet(latest.finalWebS3Key, {
            ttlSeconds: 1800,
            downloadFilename: `${baseName}-web.${webExt}`,
          }).catch(() => null)
        : null,
    ]);

    if (hiresUrl || webUrl)
      assets.push({
        photoId: photo.id,
        filename: photo.originalFilename,
        versionNumber: latest.versionNumber,
        hiresUrl,
        webUrl,
      });
  }

  return json({ assets });
});
