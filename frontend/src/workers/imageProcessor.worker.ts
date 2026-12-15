import type { WatermarkConfig } from '@shared/types';

export interface WorkerProcessRequest {
  id: string;
  file: File;
  watermark: WatermarkConfig;
  proofMaxEdge: number;
  thumbMaxEdge: number;
  includeThumb: boolean;
}

export interface WorkerProcessResponse {
  id: string;
  ok: true;
  width: number;
  height: number;
  proofBlob: Blob;
  thumbBlob?: Blob;
}

export interface WorkerProcessError {
  id: string;
  ok: false;
  error: string;
}

function fitDimensions(
  srcW: number,
  srcH: number,
  maxEdge: number,
): { width: number; height: number } {
  const longest = Math.max(srcW, srcH);
  if (longest <= maxEdge) {
    return { width: srcW, height: srcH };
  }
  const ratio = maxEdge / longest;
  return {
    width: Math.max(1, Math.round(srcW * ratio)),
    height: Math.max(1, Math.round(srcH * ratio)),
  };
}

async function loadLogoBitmap(dataUrl: string | null | undefined): Promise<ImageBitmap | null> {
  if (!dataUrl) return null;
  try {
    const res = await fetch(dataUrl);
    if (!res.ok) return null;
    const blob = await res.blob();
    return await createImageBitmap(blob);
  } catch {
    return null;
  }
}

function drawWatermark(
  ctx: OffscreenCanvasRenderingContext2D,
  width: number,
  height: number,
  config: WatermarkConfig,
  logoBitmap: ImageBitmap | null,
): void {
  const opacity = Math.max(0.05, Math.min(1, config.opacity));
  const scale = config.scale ?? 1;

  ctx.save();
  ctx.globalAlpha = opacity;

  const useLogo = config.mode === 'logo' && logoBitmap !== null;

  if (useLogo && logoBitmap) {
    const baseLogoWidth = Math.max(48, Math.min(width, height) * 0.24 * scale);
    const logoAspect = logoBitmap.height / logoBitmap.width;
    const logoW = baseLogoWidth;
    const logoH = baseLogoWidth * logoAspect;

    if (config.position === 'center') {
      ctx.drawImage(logoBitmap, (width - logoW) / 2, (height - logoH) / 2, logoW, logoH);
    } else if (config.position === 'bottom-right') {
      const pad = Math.max(16, width * 0.035);
      ctx.drawImage(logoBitmap, width - logoW - pad, height - logoH - pad, logoW, logoH);
    } else {
      const tileW = logoW * 0.65;
      const tileH = logoH * 0.65;
      const stepX = Math.max(tileW * 1.8, width / 3.2);
      const stepY = Math.max(tileH * 2.2, height / 3.2);
      ctx.translate(width / 2, height / 2);
      ctx.rotate((-28 * Math.PI) / 180);
      for (let y = -height; y <= height; y += stepY) {
        for (let x = -width; x <= width; x += stepX) {
          ctx.drawImage(logoBitmap, x - tileW / 2, y - tileH / 2, tileW, tileH);
        }
      }
    }
    ctx.restore();
    return;
  }

  const text = (config.text || 'DELIVERY MANAGER').trim();
  const baseFontSize = Math.max(14, Math.round(Math.min(width, height) * 0.045 * scale));
  ctx.font = `600 ${baseFontSize}px "Inter", "Helvetica Neue", Arial, sans-serif`;
  ctx.fillStyle = '#FFFFFF';
  ctx.strokeStyle = 'rgba(0, 0, 0, 0.55)';
  ctx.lineWidth = Math.max(1.5, baseFontSize * 0.07);
  ctx.textBaseline = 'middle';

  const drawStrokedText = (label: string, x: number, y: number) => {
    ctx.strokeText(label, x, y);
    ctx.fillText(label, x, y);
  };

  if (config.position === 'center') {
    ctx.textAlign = 'center';
    drawStrokedText(text, width / 2, height / 2);
  } else if (config.position === 'bottom-right') {
    ctx.textAlign = 'right';
    const pad = Math.max(18, width * 0.035);
    drawStrokedText(text, width - pad, height - pad - baseFontSize * 0.2);
  } else {
    ctx.textAlign = 'center';
    const tileFontSize = Math.max(12, Math.round(baseFontSize * 0.72));
    ctx.font = `600 ${tileFontSize}px "Inter", "Helvetica Neue", Arial, sans-serif`;
    ctx.lineWidth = Math.max(1, tileFontSize * 0.07);
    const metrics = ctx.measureText(text);
    const stepX = Math.max(metrics.width + 64, width / 3);
    const stepY = Math.max(tileFontSize * 4.2, height / 3.5);

    ctx.translate(width / 2, height / 2);
    ctx.rotate((-28 * Math.PI) / 180);
    for (let y = -height; y <= height; y += stepY) {
      for (let x = -width; x <= width; x += stepX) {
        drawStrokedText(text, x, y);
      }
    }
  }

  ctx.restore();
}

async function renderVariant(
  bitmap: ImageBitmap,
  maxEdge: number,
  quality: number,
  watermark: WatermarkConfig,
  logoBitmap: ImageBitmap | null,
): Promise<Blob> {
  const { width, height } = fitDimensions(bitmap.width, bitmap.height, maxEdge);
  const canvas = new OffscreenCanvas(width, height);
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('2D OffscreenCanvas context unavailable');
  }
  ctx.drawImage(bitmap, 0, 0, width, height);
  drawWatermark(ctx, width, height, watermark, logoBitmap);
  return canvas.convertToBlob({ type: 'image/webp', quality });
}

self.onmessage = async (event: MessageEvent<WorkerProcessRequest>) => {
  const { id, file, watermark, proofMaxEdge, thumbMaxEdge, includeThumb } = event.data;
  let bitmap: ImageBitmap | null = null;
  let logoBitmap: ImageBitmap | null = null;
  try {
    bitmap = await createImageBitmap(file);
    logoBitmap = await loadLogoBitmap(watermark.logoDataUrl);

    const proofBlob = await renderVariant(
      bitmap,
      proofMaxEdge,
      0.86,
      watermark,
      logoBitmap,
    );

    const thumbBlob = includeThumb
      ? await renderVariant(bitmap, thumbMaxEdge, 0.78, watermark, logoBitmap)
      : undefined;

    const response: WorkerProcessResponse = {
      id,
      ok: true,
      width: bitmap.width,
      height: bitmap.height,
      proofBlob,
      thumbBlob,
    };
    self.postMessage(response);
  } catch (err) {
    const errorMessage = err instanceof Error ? err.message : 'Image processing failed';
    const response: WorkerProcessError = {
      id,
      ok: false,
      error: errorMessage,
    };
    self.postMessage(response);
  } finally {
    bitmap?.close();
    logoBitmap?.close();
  }
};
