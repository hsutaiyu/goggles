import { mkdir, writeFile } from 'fs/promises';
import { join } from 'path';
import sharp from 'sharp';
import type { BoundingBox } from './types.js';

export interface CropResult {
  annotationId: string;
  filename: string;
  path: string;
}

export function computeCropRegion(
  box: BoundingBox,
  imageWidth: number,
  imageHeight: number
): BoundingBox | null {
  // No overlap with image
  if (
    box.x >= imageWidth ||
    box.y >= imageHeight ||
    box.x + box.width <= 0 ||
    box.y + box.height <= 0
  ) {
    return null;
  }

  const bufferX = Math.max(40, Math.round(box.width * 0.25));
  const bufferY = Math.max(40, Math.round(box.height * 0.25));

  let x = box.x - bufferX;
  let y = box.y - bufferY;
  let width = box.width + bufferX * 2;
  let height = box.height + bufferY * 2;

  // Clamp to image bounds
  x = Math.max(0, Math.min(x, imageWidth - 1));
  y = Math.max(0, Math.min(y, imageHeight - 1));
  width = Math.min(width, imageWidth - x);
  height = Math.min(height, imageHeight - y);

  // Ensure positive dimensions
  width = Math.max(1, width);
  height = Math.max(1, height);

  return { x, y, width, height };
}

export async function saveBase64Image(
  base64Data: string,
  outputPath: string
): Promise<void> {
  const buffer = Buffer.from(base64Data, 'base64');
  await writeFile(outputPath, buffer);
}

export async function processScreenshots(
  sessionDir: string,
  globalScreenshotBase64: string | undefined,
  annotatedOverlayBase64: string | undefined,
  annotations: Array<{ id: string; element: { boundingBox: BoundingBox } }>,
  imageWidth: number,
  imageHeight: number
): Promise<{
  globalPath?: string;
  overlayPath?: string;
  zones: CropResult[];
}> {
  const zonesDir = join(sessionDir, 'zones');
  await mkdir(zonesDir, { recursive: true });

  let globalPath: string | undefined;
  if (globalScreenshotBase64) {
    globalPath = join(sessionDir, 'full-page.png');
    await saveBase64Image(globalScreenshotBase64, globalPath);
  }

  let overlayPath: string | undefined;
  if (annotatedOverlayBase64) {
    overlayPath = join(sessionDir, 'page-with-pins.png');
    await saveBase64Image(annotatedOverlayBase64, overlayPath);
  }

  const zones: CropResult[] = [];
  if (annotations.length > 0) {
    const fullImage = sharp(Buffer.from(globalScreenshotBase64 ?? annotatedOverlayBase64 ?? '', 'base64'));
    const metadata = await fullImage.metadata();
    const width = metadata.width ?? imageWidth;
    const height = metadata.height ?? imageHeight;

    for (const annotation of annotations) {
      const cropRegion = computeCropRegion(annotation.element.boundingBox, width, height);
      if (!cropRegion) {
        console.warn('[Goggles] Annotation', annotation.id, 'is outside the screenshot; skipping zone crop');
        continue;
      }

      const filename = `${annotation.id}-zone.png`;
      const outputPath = join(zonesDir, filename);

      await sharp(Buffer.from(globalScreenshotBase64 ?? '', 'base64'))
        .extract({
          left: cropRegion.x,
          top: cropRegion.y,
          width: cropRegion.width,
          height: cropRegion.height,
        })
        .png()
        .toFile(outputPath);

      zones.push({ annotationId: annotation.id, filename, path: outputPath });
    }
  }

  return { globalPath, overlayPath, zones };
}
