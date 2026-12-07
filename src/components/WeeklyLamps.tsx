import { useEffect, useRef } from "react";
import { lampIntensity, lampLitAmount, lampTintAmount } from "@/lib/weekly-report";

type Rgb = { r: number; g: number; b: number };

function hexToRgb(hex: string): Rgb {
  const value = hex.replace("#", "");
  return {
    r: Number.parseInt(value.slice(0, 2), 16),
    g: Number.parseInt(value.slice(2, 4), 16),
    b: Number.parseInt(value.slice(4, 6), 16),
  };
}

function loadImage(src: string) {
  return new Promise<HTMLImageElement>((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error(src));
    image.src = src;
  });
}

function coverRect(srcW: number, srcH: number, dstW: number, dstH: number) {
  const scale = Math.max(dstW / srcW, dstH / srcH);
  const width = srcW * scale;
  const height = srcH * scale;
  return { x: (dstW - width) / 2, y: (dstH - height) / 2, width, height, scale };
}

function maskBox(image: ImageData) {
  const { width, height, data } = image;
  let minX = width;
  let minY = height;
  let maxX = 0;
  let maxY = 0;
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      if (data[(y * width + x) * 4] <= 28) continue;
      if (x < minX) minX = x;
      if (y < minY) minY = y;
      if (x > maxX) maxX = x;
      if (y > maxY) maxY = y;
    }
  }
  if (maxX <= minX || maxY <= minY) return null;
  return {
    cx: (minX + maxX) / 2,
    cy: (minY + maxY) / 2,
    rx: (maxX - minX) / 2,
    ry: (maxY - minY) / 2,
  };
}

/** 中性罩布 × 用户色，离屏算好 alpha，再由调用方 source-over 叠回。 */
export function tintShadeImage(
  base: ImageData,
  mask: ImageData,
  color: Rgb,
  hours: number,
) {
  const intensity = lampIntensity(hours);
  const tint = lampTintAmount(intensity);
  const lit = lampLitAmount(intensity);
  const out = new ImageData(base.width, base.height);
  const src = base.data;
  const shade = mask.data;
  const dst = out.data;
  const count = Math.min(src.length, shade.length, dst.length);
  for (let i = 0; i < count; i += 4) {
    const coverage = shade[i] / 255;
    if (coverage <= 0) continue;
    dst[i] = src[i] * (1 - tint) + color.r * tint;
    dst[i + 1] = src[i + 1] * (1 - tint) + color.g * tint;
    dst[i + 2] = src[i + 2] * (1 - tint) + color.b * tint;
    dst[i + 3] = Math.round(coverage * lit * 255);
  }
  return out;
}

function drawHalo(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  radius: number,
  color: string,
  alpha: number,
) {
  const gradient = ctx.createRadialGradient(x, y, radius * 0.55, x, y, radius);
  gradient.addColorStop(0, "rgba(0,0,0,0)");
  gradient.addColorStop(0.62, hexAlpha(color, alpha));
  gradient.addColorStop(1, "rgba(0,0,0,0)");
  ctx.save();
  ctx.globalCompositeOperation = "source-over";
  ctx.fillStyle = gradient;
  ctx.beginPath();
  ctx.arc(x, y, radius, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

function hexAlpha(hex: string, alpha: number) {
  const { r, g, b } = hexToRgb(hex);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

export function WeeklyLamps({
  selfColor,
  partnerColor,
  sharedColor,
  selfHours,
  partnerHours,
  sharedHours,
}: {
  selfColor: string;
  partnerColor: string;
  sharedColor: string;
  selfHours: number;
  partnerHours: number;
  sharedHours: number;
}) {
  const ref = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    let dead = false;
    const paint = async () => {
      const [base, leftMask, rightMask] = await Promise.all([
        loadImage("/weekly/lamps-neutral.jpg"),
        loadImage("/weekly/mask-left-shade.png"),
        loadImage("/weekly/mask-right-shade.png"),
      ]);
      if (dead || !ref.current) return;
      const view = ref.current;
      const width = Math.max(1, Math.round(view.clientWidth * devicePixelRatio));
      const height = Math.max(1, Math.round(view.clientHeight * devicePixelRatio));
      view.width = width;
      view.height = height;
      const ctx = view.getContext("2d");
      if (!ctx) return;
      const rect = coverRect(base.naturalWidth, base.naturalHeight, width, height);
      ctx.globalCompositeOperation = "source-over";
      ctx.drawImage(base, rect.x, rect.y, rect.width, rect.height);

      const scratch = document.createElement("canvas");
      scratch.width = base.naturalWidth;
      scratch.height = base.naturalHeight;
      const sg = scratch.getContext("2d", { willReadFrequently: true });
      if (!sg) return;
      sg.drawImage(base, 0, 0);
      const baseData = sg.getImageData(0, 0, scratch.width, scratch.height);
      const masks = [
        { image: leftMask, color: selfColor, hours: selfHours },
        { image: rightMask, color: partnerColor, hours: partnerHours },
      ];
      const centers: { x: number; y: number; radius: number; color: string; hours: number }[] = [];
      for (const lamp of masks) {
        sg.clearRect(0, 0, scratch.width, scratch.height);
        sg.drawImage(lamp.image, 0, 0, scratch.width, scratch.height);
        const maskData = sg.getImageData(0, 0, scratch.width, scratch.height);
        const tinted = tintShadeImage(baseData, maskData, hexToRgb(lamp.color), lamp.hours);
        sg.putImageData(tinted, 0, 0);
        ctx.globalCompositeOperation = "source-over";
        ctx.drawImage(scratch, rect.x, rect.y, rect.width, rect.height);
        const box = maskBox(maskData);
        if (!box) continue;
        centers.push({
          x: rect.x + (box.cx / scratch.width) * rect.width,
          y: rect.y + (box.cy / scratch.height) * rect.height,
          radius: Math.max(box.rx, box.ry) * rect.scale,
          color: lamp.color,
          hours: lamp.hours,
        });
      }
      for (const lamp of centers) {
        const intensity = lampIntensity(lamp.hours);
        drawHalo(
          ctx,
          lamp.x,
          lamp.y,
          lamp.radius * (1.35 + intensity * 0.85),
          lamp.color,
          0.05 + intensity * 0.16,
        );
      }
      if (sharedHours > 0 && centers.length === 2) {
        const [a, b] = centers;
        const intensity = lampIntensity(sharedHours);
        drawHalo(
          ctx,
          (a.x + b.x) / 2,
          Math.max(a.y, b.y) + Math.min(a.radius, b.radius) * 0.35,
          (Math.abs(a.x - b.x) / 2) * (0.7 + intensity * 0.45),
          sharedColor,
          0.04 + intensity * 0.14,
        );
      }
    };
    void paint().catch(() => undefined);
    return () => {
      dead = true;
    };
  }, [partnerColor, partnerHours, selfColor, selfHours, sharedColor, sharedHours]);

  return <canvas ref={ref} className="report-lamps" aria-hidden />;
}
