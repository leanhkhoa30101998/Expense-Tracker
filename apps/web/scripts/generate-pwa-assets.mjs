import { format } from 'prettier';
import { chromium } from '@playwright/test';
import { mkdir, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

// Reproducible vector/canvas assets; no remote images, fonts or image-generation service.
const directory = fileURLToPath(new URL('../public/pwa/', import.meta.url));
await mkdir(directory, { recursive: true });
const logo = `<svg xmlns="http://www.w3.org/2000/svg" width="1024" height="1024" viewBox="0 0 512 512"><rect width="512" height="512" fill="#6951a3"/><g transform="translate(51 72) scale(.8)"><g fill="none" stroke="#91c9ad" stroke-width="20" stroke-linecap="round"><path d="M120 210a140 140 0 1 1 275 0"/><path d="M410 60l12-28m22 52 23-18"/></g><g fill="#91c9ad"><ellipse cx="256" cy="120" rx="52" ry="16"/><path d="M204 135q52 27 104 0v23q-52 28-104 0zm0 39q52 27 104 0v23q-52 28-104 0z"/></g><path fill="white" fill-rule="evenodd" d="M90 274l36-52q18-27 52-27h92q30 0 52 25l37 43 39 16q22 8 22 35v30h-38a48 48 0 0 0-94 0H179a48 48 0 0 0-94 0H64v-35q0-23 26-35zm61-40-27 38h89v-52h-32q-19 0-30 14zm79-14v52h89l-30-34q-14-18-32-18z"/><g fill="white"><circle cx="132" cy="350" r="33"/><circle cx="335" cy="350" r="33"/></g><g fill="#6951a3"><circle cx="132" cy="350" r="14"/><circle cx="335" cy="350" r="14"/></g></g></svg>`;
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
        context.fillText('Sắm Ô Tô', width / 2, height / 2 + size * 0.55);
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
