// Rasterise the nurse mark into PWA icons (192, 512, maskable 512) with sharp.
import sharp from 'sharp';
import fs from 'node:fs';
const out = new URL('../web/public/icons/', import.meta.url);
fs.mkdirSync(out, { recursive: true });
const mark = (pad) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${-pad} ${-pad} ${40 + 2 * pad} ${40 + 2 * pad}">
<rect x="${-pad}" y="${-pad}" width="${40 + 2 * pad}" height="${40 + 2 * pad}" fill="#0B9E3A"/>
<path d="M20 9c-7.2 0-13 4.5-13 10 0 3.1 1.8 5.8 4.7 7.7L10.5 32l5.6-3.3c1.2.3 2.5.4 3.9.4 7.2 0 13-4.5 13-10S27.2 9 20 9z" fill="#FFFFFF"/>
<path d="M12.5 19.5h3.5l2-4 3 8 2-4h4.5" fill="none" stroke="#0B9E3A" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
for (const [name, size, pad] of [['icon-192.png', 192, 2], ['icon-512.png', 512, 2], ['maskable-512.png', 512, 10]]) {
  await sharp(Buffer.from(mark(pad))).resize(size, size).png().toFile(new URL(name, out).pathname);
}
console.log('icons written');
