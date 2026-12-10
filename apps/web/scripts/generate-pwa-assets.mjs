import { format } from 'prettier';
import { chromium } from '@playwright/test';
import { mkdir, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

// Reproducible vector/canvas assets; no remote images, fonts or image-generation service.
const directory = fileURLToPath(new URL('../public/pwa/', import.meta.url));
await mkdir(directory, { recursive: true });
const logo = `<svg xmlns="http://www.w3.org/2000/svg" width="1024" height="1024" viewBox="0 0 1024 1024"><defs><linearGradient id="g" x2="1" y2="1"><stop stop-color="#6951a3"/><stop offset="1" stop-color="#4b8869"/></linearGradient></defs><rect width="1024" height="1024" fill="url(#g)"/><text x="512" y="660" text-anchor="middle" font-family="Arial,sans-serif" font-size="580" font-weight="700" fill="#fff">s.</text></svg>`;
await writeFile(`${directory}/icon.svg`, logo);
const browser = await chromium.launch();
const page = await browser.newPage();
async function render(name, width, height, splash = false) {
  const data = await page.evaluate(
    async ({ logo, width, height, splash }) => {
      const canvas = globalThis.document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      const context = canvas.getContext('2d');
      if (!context) throw new Error('Canvas unavailable');
      context.fillStyle = '#faf9f6';
      context.fillRect(0, 0, width, height);
      const image = new globalThis.Image();
      image.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(logo)}`;
      await image.decode();
      if (splash) {
        const size = Math.round(Math.min(width, height) * 0.23);
        context.save();
        context.beginPath();
        context.roundRect(
          (width - size) / 2,
          (height - size) / 2 - size * 0.3,
          size,
          size,
          size * 0.22,
        );
        context.clip();
        context.drawImage(image, (width - size) / 2, (height - size) / 2 - size * 0.3, size, size);
        context.restore();
        context.fillStyle = '#332a45';
        context.font = `600 ${Math.round(Math.min(width, height) * 0.044)}px Arial,sans-serif`;
        context.textAlign = 'center';
        context.fillText('Sổ Chi Tiêu', width / 2, height / 2 + size * 0.55);
      } else context.drawImage(image, 0, 0, width, height);
      return canvas.toDataURL('image/png').split(',')[1];
    },
    { logo, width, height, splash },
  );
  await writeFile(`${directory}/${name}.png`, Buffer.from(data, 'base64'));
}
for (const size of [192, 512]) {
  await render(`icon-${size}`, size, size);
  await render(`maskable-${size}`, size, size);
}
await render('apple-touch-icon', 180, 180);
const devices = [
  [375, 667, 2],
  [375, 812, 3],
  [390, 844, 3],
  [393, 852, 3],
  [402, 874, 3],
  [414, 896, 2],
  [430, 932, 3],
  [440, 956, 3],
  [768, 1024, 2],
  [810, 1080, 2],
  [820, 1180, 2],
  [834, 1194, 2],
  [1024, 1366, 2],
];
const links = [];
for (const [w, h, dpr] of devices)
  for (const landscape of [false, true]) {
    const width = (landscape ? h : w) * dpr,
      height = (landscape ? w : h) * dpr,
      name = `startup-${width}x${height}`;
    await render(name, width, height, true);
    links.push(
      `<link rel="apple-touch-startup-image" href="/pwa/${name}.png" media="(device-width: ${w}px) and (device-height: ${h}px) and (-webkit-device-pixel-ratio: ${dpr}) and (orientation: ${landscape ? 'landscape' : 'portrait'})" />`,
    );
  }
await writeFile(
  `${directory}/startup-links.html`,
  await format(links.join('\n') + '\n', { parser: 'html' }),
);
await browser.close();
