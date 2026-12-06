import { useEffect, useRef } from 'react';
import type { WatermarkConfig } from '@shared/types';
import styles from './WatermarkPreview.module.scss';

export function WatermarkPreview({ config }: { config: WatermarkConfig }) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let cancelled = false;

    const render = async () => {
      const w = canvas.width;
      const h = canvas.height;

      // Studio backdrop simulation
      const grad = ctx.createLinearGradient(0, 0, w, h);
      grad.addColorStop(0, '#302e2a');
      grad.addColorStop(0.5, '#59554d');
      grad.addColorStop(1, '#22211e');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, w, h);

      // Subtle architectural grid silhouette
      ctx.strokeStyle = 'rgba(255,255,255,0.06)';
      ctx.lineWidth = 1;
      ctx.strokeRect(w * 0.14, h * 0.14, w * 0.72, h * 0.72);

      let logoImg: HTMLImageElement | null = null;
      if (config.mode === 'logo' && config.logoDataUrl) {
        logoImg = await new Promise<HTMLImageElement | null>((resolve) => {
          const img = new Image();
          img.crossOrigin = 'anonymous';
          img.onload = () => resolve(img);
          img.onerror = () => resolve(null);
          img.src = config.logoDataUrl!;
        });
      }
      if (cancelled) return;

      ctx.save();
      ctx.globalAlpha = Math.max(0.05, Math.min(1, config.opacity));
      const scale = config.scale ?? 1;

      if (config.mode === 'logo' && logoImg) {
        const logoW = Math.max(40, Math.min(w, h) * 0.28 * scale);
        const logoH = logoW * (logoImg.height / logoImg.width);
        if (config.position === 'center') {
          ctx.drawImage(logoImg, (w - logoW) / 2, (h - logoH) / 2, logoW, logoH);
        } else if (config.position === 'bottom-right') {
          ctx.drawImage(logoImg, w - logoW - 14, h - logoH - 14, logoW, logoH);
        } else {
          const tw = logoW * 0.65;
          const th = logoH * 0.65;
          ctx.translate(w / 2, h / 2);
          ctx.rotate((-28 * Math.PI) / 180);
          for (let y = -h; y <= h; y += Math.max(th * 2.1, h / 3)) {
            for (let x = -w; x <= w; x += Math.max(tw * 1.8, w / 3)) {
              ctx.drawImage(logoImg, x - tw / 2, y - th / 2, tw, th);
            }
          }
        }
      } else {
        const text = (config.text || 'DELIVERY MANAGER').trim();
        const fontSize = Math.max(12, Math.round(Math.min(w, h) * 0.08 * scale));
        ctx.font = `600 ${fontSize}px Inter, sans-serif`;
        ctx.fillStyle = '#FFFFFF';
        ctx.strokeStyle = 'rgba(0,0,0,0.55)';
        ctx.lineWidth = Math.max(1, fontSize * 0.08);
        ctx.textBaseline = 'middle';

        const stamp = (x: number, y: number) => {
          ctx.strokeText(text, x, y);
          ctx.fillText(text, x, y);
        };

        if (config.position === 'center') {
          ctx.textAlign = 'center';
          stamp(w / 2, h / 2);
        } else if (config.position === 'bottom-right') {
          ctx.textAlign = 'right';
          stamp(w - 14, h - 16);
        } else {
          ctx.textAlign = 'center';
          const tileSize = Math.max(10, Math.round(fontSize * 0.7));
          ctx.font = `600 ${tileSize}px Inter, sans-serif`;
          const stepX = Math.max(ctx.measureText(text).width + 32, w / 2.6);
          const stepY = Math.max(tileSize * 3.8, h / 3);
          ctx.translate(w / 2, h / 2);
          ctx.rotate((-28 * Math.PI) / 180);
          for (let y = -h; y <= h; y += stepY) {
            for (let x = -w; x <= w; x += stepX) {
              stamp(x, y);
            }
          }
        }
      }
      ctx.restore();
    };

    void render();
    return () => {
      cancelled = true;
    };
  }, [config]);

  return (
    <div className={styles.previewBox}>
      <canvas ref={canvasRef} width={480} height={300} className={styles.canvas} />
      <div className={styles.caption}>
        <span>Live Proof Stamp Preview</span>
        <span>
          {config.position} · {Math.round(config.opacity * 100)}%
        </span>
      </div>
    </div>
  );
}
