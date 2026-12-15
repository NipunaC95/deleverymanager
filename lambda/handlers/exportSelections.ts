import { createHandler, json, fail, respond } from 'delivery-manager-shared/http';
import { requireAdmin } from 'delivery-manager-shared/auth';
import { getGallery, listPhotos } from 'delivery-manager-shared/db/repository';

function escapeCsvCell(v: string): string {
  return /[",\n\r]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v;
}

export const handler = createHandler(async (req) => {
  if (!requireAdmin(req)) return fail(401, 'Authentication required');

  const id = req.param('id');
  const format = req.queryParam('format');
  const gallery = await getGallery(id);

  if (!gallery) return fail(404, 'Gallery not found.');

  const selected = (await listPhotos(id)).filter((p) => p.isSelected);
  const filenames = selected.map((p) => p.originalFilename);
  const basenames = filenames.map((f) => f.replace(/\.[^/.]+$/, ''));
  const captureOneList = filenames.join('\n');
  const csv = [
    'sort_order,filename,basename,selection_note,approval_status',
    ...selected.map((p) =>
      [
        String(p.sortOrder + 1),
        escapeCsvCell(p.originalFilename),
        escapeCsvCell(p.originalFilename.replace(/\.[^/.]+$/, '')),
        escapeCsvCell(p.selectionNote ?? ''),
        escapeCsvCell(p.approvalStatus),
      ].join(','),
    ),
  ].join('\n');

  if (format === 'csv')
    return respond(csv, {
      headers: {
        'Content-Type': 'text/csv; charset=utf-8',
        'Content-Disposition': `attachment; filename="${gallery.slug}-selections.csv"`,
      },
    });

  if (format === 'txt')
    return respond(captureOneList, {
      headers: {
        'Content-Type': 'text/plain; charset=utf-8',
        'Content-Disposition': `attachment; filename="${gallery.slug}-selections.txt"`,
      },
    });

  return json({
    count: selected.length,
    filenames,
    lightroomList: filenames.join(', '),
    lightroomBasenames: basenames.join(', '),
    captureOneList,
    csv,
  });
});
