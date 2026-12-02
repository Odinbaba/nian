// Renders the shared brand assets for desktop and mobile.
import { Resvg } from '@resvg/resvg-js';
import fs from 'node:fs';
import path from 'node:path';
import pngToIco from 'png-to-ico';
import { PNG } from 'pngjs';

const root = path.resolve(import.meta.dirname, '..');
const svg = fs.readFileSync(path.join(root, '..', 'docs', 'brand', 'logo.svg'), 'utf8');
const render = (src, w) => new Resvg(src, { fitTo: { mode: 'width', value: w } }).render().asPng();
const out = (p, buf) => {
  fs.mkdirSync(path.dirname(p), { recursive: true });
  fs.writeFileSync(p, buf);
};

// Desktop
out(path.join(root, 'electron/icons/icon.png'), render(svg, 512));
const icoSizes = [256, 128, 64, 48, 32, 24, 16];
out(path.join(root, 'build/icon.ico'), await pngToIco(icoSizes.map((s) => render(svg, s))));
// Tray: knot only, no background, so it reads on light and dark taskbars.
const glyph = svg.replace(/<rect[^>]*\/>/, '').replace(/<circle[^>]*\/>/g, '').replace('viewBox="0 0 256 256"', 'viewBox="48 52 160 160"');
out(path.join(root, 'electron/icons/tray.png'), render(glyph, 32));
out(path.join(root, 'electron/icons/tray@2x.png'), render(glyph, 64));
out(path.join(root, 'public/icon-512.png'), render(svg, 512));

const ios = path.join(root, 'ios/App/App/Assets.xcassets');
if (fs.existsSync(ios)) {
  const icon = PNG.sync.read(render(svg.replace(' rx="58"', ''), 1024));
  out(path.join(ios, 'AppIcon.appiconset/AppIcon-512@2x.png'), PNG.sync.write(icon, { colorType: 2 }));
  out(path.join(ios, 'Splash.imageset/knot.png'), render(glyph, 256));
}

// Android launcher icons (legacy + adaptive foreground) and a monochrome status-bar glyph.
const res = path.join(root, 'android/app/src/main/res');
if (fs.existsSync(res)) {
  const dens = { mdpi: 1, hdpi: 1.5, xhdpi: 2, xxhdpi: 3, xxxhdpi: 4 };
  const fg = glyph.replace('viewBox="48 52 160 160"', 'viewBox="-4 0 264 264"');
  const mono = glyph.replace(/stroke="url\(#[a-z]+\)"/g, 'stroke="#ffffff"').replace(/<g filter[\s\S]*?<\/g>/, '').replace('viewBox="48 52 160 160"', 'viewBox="40 44 176 176"');
  for (const [d, k] of Object.entries(dens)) {
    out(path.join(res, `mipmap-${d}/ic_launcher.png`), render(svg, Math.round(48 * k)));
    out(path.join(res, `mipmap-${d}/ic_launcher_round.png`), render(svg.replace('rx="58"', 'rx="128"'), Math.round(48 * k)));
    out(path.join(res, `mipmap-${d}/ic_launcher_foreground.png`), render(fg, Math.round(108 * k)));
    out(path.join(res, `drawable-${d}/ic_stat_nian.png`), render(mono, Math.round(24 * k)));
  }
}
console.log('icons ok');
