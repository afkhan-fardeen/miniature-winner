/**
 * Reproducible export of every Klyroo Sentinel brand asset into public/.
 *
 *   pnpm brand:build
 *
 * Source of truth for the artwork is src/ui/brand/logo-art.ts (symbol and wordmark geometry). This
 * script renders it to SVG, PNG (sharp), ICO, the web manifest and the 1200x630 share images
 * (next/og, bundled Geist Regular). Output is deterministic: running it twice yields identical files.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import { ImageResponse } from 'next/dist/compiled/@vercel/og/index.node.js';
import { BRAND_COLOR, EYE_D, PUPIL, TILE_D, lockupSvg } from '../../src/ui/brand/logo-art.ts';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const PUB = path.join(ROOT, 'public');
const out = (...p) => path.join(PUB, ...p);
const write = (file, data) => {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, data);
};

const VARIANTS = { light: 'light', dark: 'dark', 'mono-ink': 'monoInk', 'mono-white': 'monoWhite' };
const KINDS = ['symbol', 'horizontal', 'stacked', 'wordmark', 'parent', 'endorsed'];
const KIND_FILE = { parent: 'klyroo' };
const SIZES = [16, 32, 48, 64, 128, 256, 512, 1024];

// Start clean so removed variants do not linger.
fs.rmSync(out('brand'), { recursive: true, force: true });
fs.rmSync(out('og'), { recursive: true, force: true });

/** Rasterise an SVG string so its width is `width` px (transparent background). */
async function png(svg, width, file, bg) {
  const m = svg.match(/viewBox="0 0 ([\d.]+) ([\d.]+)"/);
  const vw = Number(m[1]);
  let img = sharp(Buffer.from(svg), { density: Math.max(72, (72 * width * 2) / vw) }).resize({
    width,
  });
  if (bg) img = img.flatten({ background: bg });
  const buf = await img.png({ compressionLevel: 9 }).toBuffer();
  if (file) write(file, buf);
  return buf;
}

/* ------------------------------------------------------------ logo SVG + PNG */
for (const kind of KINDS) {
  for (const [name, variant] of Object.entries(VARIANTS)) {
    const base = `${KIND_FILE[kind] ?? kind}-${name}`;
    const label = kind === 'parent' ? 'Klyroo' : 'Klyroo Sentinel';
    const svg = lockupSvg(kind, variant, { title: label });
    write(out('brand', 'svg', `${base}.svg`), svg + '\n');
    const widths = kind === 'symbol' ? SIZES : [256, 512, 1024, 2048];
    for (const w of widths) await png(svg, w, out('brand', 'png', `${base}-${w}.png`));
  }
}

/* ------------------------------------------------------------ app icons */
/**
 * App icon: the aperture itself (paper eye, orange pupil) on an ink plate, no inner tile.
 * `scale` is the eye width over the canvas width; the almond is 22.8 units wide on the 32 grid.
 */
function appIconSvg(size, { scale, radius = 0 }) {
  const k = (size * scale) / 22.8;
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${size} ${size}" width="${size}" height="${size}">` +
    `<rect width="${size}" height="${size}" rx="${radius}" fill="${BRAND_COLOR.ink}"/>` +
    `<g transform="translate(${size / 2} ${size / 2}) scale(${k}) translate(-16 -16)">` +
    `<path fill="${BRAND_COLOR.paper}" d="${EYE_D}"/>` +
    `<circle fill="${BRAND_COLOR.accent}" cx="${PUPIL.cx}" cy="${PUPIL.cy}" r="${PUPIL.r}"/></g></svg>`
  );
}

// Browser tab icon: ink tile with accent pupil; flips to a paper tile in dark tab strips.
write(
  out('icon.svg'),
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32" width="32" height="32">` +
    `<title>Klyroo Sentinel</title>` +
    `<style>.t{fill:${BRAND_COLOR.ink}}@media (prefers-color-scheme:dark){.t{fill:${BRAND_COLOR.paper}}}</style>` +
    `<path class="t" fill-rule="evenodd" d="${TILE_D}${EYE_D}"/>` +
    `<circle fill="${BRAND_COLOR.accent}" cx="${PUPIL.cx}" cy="${PUPIL.cy}" r="${PUPIL.r}"/></svg>\n`,
);

await png(appIconSvg(512, { scale: 0.66, radius: 115 }), 512, out('icon-512.png'));
await png(appIconSvg(512, { scale: 0.66, radius: 115 }), 192, out('icon-192.png'));
await png(appIconSvg(512, { scale: 0.66 }), 180, out('apple-touch-icon.png'), BRAND_COLOR.ink);
await png(appIconSvg(512, { scale: 0.54 }), 512, out('icon-maskable-512.png'), BRAND_COLOR.ink);
await png(appIconSvg(512, { scale: 0.54 }), 192, out('icon-maskable-192.png'), BRAND_COLOR.ink);

// favicon.ico: PNG-compressed frames at 16, 32 and 48 (tile symbol, no plate, so it uses every pixel).
const tabSvg = lockupSvg('symbol', 'light', { title: 'Klyroo Sentinel' });
const frames = [];
for (const s of [16, 32, 48]) frames.push({ s, buf: await png(tabSvg, s) });
const header = Buffer.alloc(6);
header.writeUInt16LE(1, 2);
header.writeUInt16LE(frames.length, 4);
let offset = 6 + frames.length * 16;
const dir = frames.map(({ s, buf }) => {
  const e = Buffer.alloc(16);
  e.writeUInt8(s, 0);
  e.writeUInt8(s, 1);
  e.writeUInt16LE(1, 4);
  e.writeUInt16LE(32, 6);
  e.writeUInt32LE(buf.length, 8);
  e.writeUInt32LE(offset, 12);
  offset += buf.length;
  return e;
});
write(out('favicon.ico'), Buffer.concat([header, ...dir, ...frames.map((f) => f.buf)]));
await png(tabSvg, 32, out('favicon-32.png'));

/* ------------------------------------------------------------ email-safe logo */
// Light horizontal lockup, 2x of a 36 px high image, on white (email cards are always white).
{
  const svg = lockupSvg('horizontal', 'light', { title: 'Klyroo Sentinel' });
  const m = svg.match(/viewBox="0 0 ([\d.]+) ([\d.]+)"/);
  const w = Math.round((72 * Number(m[1])) / Number(m[2]));
  await png(svg, w, out('brand', 'email', 'logo-horizontal.png'), '#ffffff');
  console.log(`email logo: ${w}x72 (display ${w / 2}x36)`);
}

/* ------------------------------------------------------------ manifest */
write(
  out('site.webmanifest'),
  JSON.stringify(
    {
      name: 'Klyroo Sentinel',
      short_name: 'Sentinel',
      description: 'Know when something breaks in your Shopify store.',
      start_url: '/sites',
      display: 'standalone',
      background_color: '#eaeaea',
      theme_color: BRAND_COLOR.ink,
      icons: [
        { src: '/icon.svg', sizes: 'any', type: 'image/svg+xml' },
        { src: '/icon-192.png', sizes: '192x192', type: 'image/png' },
        { src: '/icon-512.png', sizes: '512x512', type: 'image/png' },
        { src: '/icon-maskable-192.png', sizes: '192x192', type: 'image/png', purpose: 'maskable' },
        { src: '/icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
      ],
    },
    null,
    2,
  ) + '\n',
);

/* ------------------------------------------------------------ share images (1200x630) */
const font = fs.readFileSync(
  path.join(ROOT, 'node_modules/next/dist/compiled/@vercel/og/Geist-Regular.ttf'),
);
const h = (type, style, children, extra = {}) => ({
  type,
  props: { ...extra, style: { display: 'flex', ...style }, children },
});
const dataUri = (svg) => `data:image/svg+xml;base64,${Buffer.from(svg).toString('base64')}`;
const logo = (kind, variant, height) => {
  const svg = lockupSvg(kind, variant);
  const m = svg.match(/viewBox="0 0 ([\d.]+) ([\d.]+)"/);
  return {
    type: 'img',
    props: {
      src: dataUri(svg),
      width: Math.round((height * Number(m[1])) / Number(m[2])),
      height,
      style: {},
    },
  };
};
const SEV = {
  crit: {
    c: '#be1238',
    bg: '#fdecef',
    label: 'Critical',
    d: 'M8.5 2h7L21 8.5v7L15.5 22h-7L3 15.5v-7zM12 7v6M12 16.5h.01',
  },
  warn: {
    c: '#b86e00',
    bg: '#fff3d9',
    label: 'Warning',
    d: 'M12 3 22 20H2zM12 10v4.5M12 17.4h.01',
  },
  info: {
    c: '#1b7fbf',
    bg: '#e3f1fa',
    label: 'Info',
    d: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM12 11v5.5M12 7.6h.01',
  },
};
const sevIcon = (k) => ({
  type: 'svg',
  props: {
    width: 22,
    height: 22,
    viewBox: '0 0 24 24',
    fill: 'none',
    stroke: SEV[k].c,
    strokeWidth: 1.9,
    strokeLinecap: 'round',
    strokeLinejoin: 'round',
    children: { type: 'path', props: { d: SEV[k].d } },
  },
});
const row = (k, text, meta) =>
  h(
    'div',
    {
      alignItems: 'center',
      gap: 14,
      padding: '16px 0',
      borderBottom: '1px solid rgba(18,18,18,0.1)',
    },
    [
      h(
        'div',
        {
          alignItems: 'center',
          gap: 6,
          padding: '5px 10px 5px 8px',
          borderRadius: 999,
          background: SEV[k].bg,
          color: SEV[k].c,
          fontSize: 18,
        },
        [sevIcon(k), SEV[k].label],
      ),
      h('div', { flexDirection: 'column', flex: 1, gap: 2 }, [
        h('div', { fontSize: 22, color: '#1a1a1a' }, text),
        h('div', { fontSize: 16, color: '#5e5e5e' }, meta),
      ]),
    ],
  );
const previewCard = h(
  'div',
  {
    flexDirection: 'column',
    width: 470,
    padding: '14px 26px 8px',
    background: '#ffffff',
    borderRadius: 16,
    boxShadow: '0 0 0 1px rgba(18,18,18,0.08), 0 30px 60px -20px rgba(18,18,18,0.3)',
  },
  [
    h(
      'div',
      {
        alignItems: 'center',
        justifyContent: 'space-between',
        padding: '10px 0 6px',
        fontSize: 16,
        color: '#5e5e5e',
      },
      [
        'example-store.com',
        h(
          'div',
          {
            padding: '4px 8px',
            borderRadius: 999,
            background: BRAND_COLOR.accent,
            color: '#1a1a1a',
            fontSize: 13,
          },
          '3 open',
        ),
      ],
    ),
    row('crit', '/products/black-leggings returns 404', 'Detected 4 minutes ago'),
    row('warn', 'Hero image is 2.4 MB', 'Home page, 1 URL'),
    row('info', 'Canonical tag changed', 'Collection page, 12 URLs'),
  ],
);
const planRow = (name, note, price, featured) =>
  h(
    'div',
    {
      alignItems: 'center',
      justifyContent: 'space-between',
      padding: '20px 0',
      borderBottom: '1px solid rgba(18,18,18,0.1)',
    },
    [
      h('div', { flexDirection: 'column', gap: 4 }, [
        h('div', { alignItems: 'center', gap: 10, fontSize: 28, color: '#1a1a1a' }, [
          name,
          featured
            ? h(
                'div',
                {
                  padding: '3px 8px',
                  borderRadius: 999,
                  background: BRAND_COLOR.accent,
                  color: '#1a1a1a',
                  fontSize: 13,
                },
                'Popular',
              )
            : '',
        ]),
        h('div', { fontSize: 17, color: '#5e5e5e' }, note),
      ]),
      h('div', { alignItems: 'baseline', gap: 4, color: '#1a1a1a' }, [
        h('div', { fontSize: 40, letterSpacing: -1 }, price),
        h('div', { fontSize: 16, color: '#5e5e5e' }, '/ month'),
      ]),
    ],
  );
const planCard = h(
  'div',
  {
    flexDirection: 'column',
    width: 450,
    padding: '4px 28px',
    background: '#ffffff',
    borderRadius: 16,
    boxShadow: '0 0 0 1px rgba(18,18,18,0.08), 0 30px 60px -20px rgba(18,18,18,0.3)',
  },
  [
    planRow('Starter', '1 site, 500 URLs', '$19', false),
    planRow('Growth', '3 sites, 5,000 URLs', '$39', true),
    planRow('Scale', '10 sites, 25,000 URLs', '$79', false),
  ],
);

const SHARE = {
  default: {
    headline: 'Know when something breaks in your Shopify store.',
    sub: 'Public pages only. No store access.',
    art: previewCard,
  },
  home: {
    headline: 'Find out first, before your customers do.',
    sub: 'Storefront monitoring for Shopify merchants.',
    art: previewCard,
  },
  pricing: {
    headline: 'Plans that scale with your catalogue.',
    sub: 'Starter, Growth and Scale.',
    art: planCard,
  },
  company: {
    parent: true,
    headline: 'Calm, focused software for online stores.',
    sub: 'Klyroo builds small apps merchants rely on.',
    art: h(
      'div',
      {
        flexDirection: 'column',
        width: 440,
        padding: '30px 30px 26px',
        background: '#ffffff',
        borderRadius: 16,
        gap: 22,
        boxShadow: '0 0 0 1px rgba(18,18,18,0.08), 0 30px 60px -20px rgba(18,18,18,0.3)',
      },
      [
        h('div', { fontSize: 16, color: '#5e5e5e' }, 'Apps by Klyroo'),
        logo('horizontal', 'light', 44),
        h(
          'div',
          { fontSize: 20, color: '#3f3f3f', lineHeight: '28px' },
          'Storefront monitoring that tells you when something breaks.',
        ),
        h(
          'div',
          {
            alignItems: 'center',
            padding: '4px 8px',
            borderRadius: 999,
            background: BRAND_COLOR.accent,
            color: '#1a1a1a',
            fontSize: 13,
            alignSelf: 'flex-start',
          },
          'Available now',
        ),
      ],
    ),
  },
};
const host = () =>
  (process.env.NEXT_PUBLIC_MARKETING_URL || 'https://watch.useklyroo.com')
    .replace(/^https?:\/\//, '')
    .replace(/\/+$/, '');

for (const [name, s] of Object.entries(SHARE)) {
  const tree = h(
    'div',
    {
      width: '100%',
      height: '100%',
      flexDirection: 'column',
      justifyContent: 'space-between',
      padding: '64px 72px',
      background: '#eaeaea',
      fontFamily: 'Geist',
    },
    [
      s.parent ? logo('parent', 'light', 40) : logo('horizontal', 'light', 48),
      h('div', { alignItems: 'center', justifyContent: 'space-between', gap: 40 }, [
        h('div', { flexDirection: 'column', gap: 22, width: 560 }, [
          h(
            'div',
            {
              fontSize: 66,
              lineHeight: '74px',
              letterSpacing: -2,
              color: '#1a1a1a',
              fontWeight: 400,
            },
            s.headline,
          ),
          h('div', { fontSize: 28, lineHeight: '38px', color: '#5e5e5e' }, s.sub),
        ]),
        s.art,
      ]),
      h(
        'div',
        { alignItems: 'center', justifyContent: 'space-between', fontSize: 20, color: '#5e5e5e' },
        [
          h('div', {}, s.parent ? 'useklyroo.com' : host()),
          h('div', {}, s.parent ? '' : 'a Klyroo product'),
        ],
      ),
    ],
  );
  const res = new ImageResponse(tree, {
    width: 1200,
    height: 630,
    fonts: [{ name: 'Geist', data: font, weight: 400, style: 'normal' }],
  });
  write(out('og', `${name}.png`), Buffer.from(await res.arrayBuffer()));
}

console.log('brand assets written to public/');
