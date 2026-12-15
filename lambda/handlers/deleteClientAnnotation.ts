import { createHandler, json, fail } from 'delivery-manager-shared/http';
import { sessionGallery } from 'delivery-manager-shared/clientPortal';
import {
  getAnnotationById,
  deleteAnnotationItem,
  refreshGalleryCounters,
} from 'delivery-manager-shared/db/repository';

export const handler = createHandler(async (req) => {
  const slug = req.param('slug');
  const annotationId = req.param('annotationId');
  const r = await sessionGallery(req, slug);

  if ('error' in r) return fail(r.status, r.error);

  const { gallery } = r;

  if (gallery.status !== 'IN_REVIEW' && gallery.status !== 'PROOFING')
    return fail(403, 'Cannot remove annotation outside proofing or active review.');

  const ann = await getAnnotationById(annotationId);

  if (!ann || ann.galleryId !== gallery.id || ann.resolved)
    return fail(404, 'Annotation not found or already resolved.');

  if (gallery.status === 'PROOFING' && ann.photoVersionId !== null)
    return fail(403, 'Cannot delete version annotations during proofing.');

  await deleteAnnotationItem(ann);
  await refreshGalleryCounters(gallery.id).catch(() => undefined);

  return json({ ok: true });
});
