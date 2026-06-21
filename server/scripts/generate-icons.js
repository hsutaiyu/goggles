import sharp from 'sharp';
import { readFileSync } from 'fs';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const sourcePath = join(__dirname, '..', '..', 'extension', 'icons', 'goggles-cat.png');
const outputDir = join(__dirname, '..', '..', 'extension', 'icons');

const sourceBuffer = readFileSync(sourcePath);

const sizes = [16, 48, 128];

for (const size of sizes) {
  await sharp(sourceBuffer)
    .resize(size, size, { fit: 'contain', background: { r: 0, g: 0, b: 0, alpha: 0 } })
    .png()
    .toFile(join(outputDir, `icon-${size}.png`));
  console.log(`Generated icon-${size}.png`);
}
