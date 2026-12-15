import { createHandler, json, fail } from 'delivery-manager-shared/http';
import { requireAdmin } from 'delivery-manager-shared/auth';
import {
  getAnnotationById,
  updateAnnotation,
  refreshGalleryCounters,
} from 'delivery-manager-shared/db/repository';

export const handler = createHandler(async (req) => {
  if (!requireAdmin(req)) return fail(401, 'Authentication required');

  const galleryId = req.param('id');
  const annotationId = req.param('annotationId');
  const body = req.json<{ resolved: boolean }>();
  const ann = await getAnnotationById(annotationId);

  if (!ann || ann.galleryId !== galleryId) return fail(404, 'Annotation not found.');

  await updateAnnotation(ann, { resolved: Boolean(body.resolved) });
  await refreshGalleryCounters(galleryId).catch(() => undefined);

  return json({ ok: true, resolved: Boolean(body.resolved) });
});
