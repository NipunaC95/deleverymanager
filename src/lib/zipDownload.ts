import { Zip, ZipPassThrough } from 'fflate';
import type { FinalDownloadAsset } from '@shared/types';

export interface ZipProgress {
  completed: number;
  total: number;
  currentFilename: string;
}

export async function downloadAssetsAsZip(
  assets: FinalDownloadAsset[],
  variant: 'hires' | 'web',
  zipFilename: string,
  onProgress?: (progress: ZipProgress) => void,
): Promise<void> {
  const entries = assets
    .map((asset) => {
      const url = variant === 'hires' ? asset.hiresUrl : asset.webUrl;
      if (!url) return null;
      const base = asset.filename.replace(/\.[^/.]+$/, '');
      const ext = variant === 'hires' ? 'jpg' : 'webp';
      return {
        url,
        name: `${base}-${variant}.${ext}`,
      };
    })
    .filter((item): item is { url: string; name: string } => item !== null);

  if (entries.length === 0) {
    throw new Error(`No ${variant === 'hires' ? 'high-res' : 'web-size'} files available.`);
  }

  const chunks: Uint8Array[] = [];
  let zipError: unknown = null;

  const zip = new Zip((err, data) => {
    if (err) {
      zipError = err;
      return;
    }
    chunks.push(data);
  });

  for (let i = 0; i < entries.length; i += 1) {
    const entry = entries[i]!;
    onProgress?.({
      completed: i,
      total: entries.length,
      currentFilename: entry.name,
    });

    const response = await fetch(entry.url);
    if (!response.ok) {
      throw new Error(`Failed to fetch ${entry.name} (${response.status})`);
    }

    const fileEntry = new ZipPassThrough(entry.name);
    zip.add(fileEntry);

    if (response.body) {
      const reader = response.body.getReader();
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        if (value) {
          fileEntry.push(value, false);
        }
      }
      fileEntry.push(new Uint8Array(0), true);
    } else {
      const buf = new Uint8Array(await response.arrayBuffer());
      fileEntry.push(buf, true);
    }

    onProgress?.({
      completed: i + 1,
      total: entries.length,
      currentFilename: entry.name,
    });
  }

  zip.end();

  if (zipError) {
    throw zipError;
  }

  const blobParts: BlobPart[] = chunks.map(
    (c) => c.buffer.slice(c.byteOffset, c.byteOffset + c.byteLength) as ArrayBuffer,
  );
  const blob = new Blob(blobParts, { type: 'application/zip' });
  const blobUrl = URL.createObjectURL(blob);

  const anchor = document.createElement('a');
  anchor.href = blobUrl;
  anchor.download = zipFilename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();

  setTimeout(() => URL.revokeObjectURL(blobUrl), 10_000);
}
