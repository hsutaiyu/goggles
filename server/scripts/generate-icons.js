import sharp from 'sharp';
import { readFileSync } from 'fs';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const svgPath = join(__dirname, '..', '..', 'extension', 'icons', 'icon.svg');
const outputDir = join(__dirname, '..', '..', 'extension', 'icons');

const svgBuffer = readFileSync(svgPath);

const sizes = [16, 48, 128];

for (const size of sizes) {
  await sharp(svgBuffer)
    .resize(size, size)
    .png()
    .toFile(join(outputDir, `icon-${size}.png`));
  console.log(`Generated icon-${size}.png`);
}
