// Pixel-level QC for portfolio images: dimensions, non-blank, region variance.
import { chromium } from 'playwright';
import { readdirSync, statSync } from 'fs';
import { join, resolve } from 'path';

const ROOT = resolve(new URL('..', import.meta.url).pathname.replace(/^\/(\w:)/, '$1'));
const DIRS = ['portfolio/instagram', 'portfolio/linkedin'];

const b = await chromium.launch({ args: ['--allow-file-access-from-files'] });
const p = await b.newPage();
await p.goto('file:///' + ROOT.replace(/\\/g, '/') + '/portfolio/', { waitUntil: 'domcontentloaded' });

for (const dir of DIRS) {
  for (const f of readdirSync(join(ROOT, dir)).filter((x) => x.endsWith('.png'))) {
    const file = join(ROOT, dir, f);
    const url = 'file:///' + file.replace(/\\/g, '/');
    const stats = await p.evaluate(async (u) => {
      const img = new Image();
      img.src = u;
      await img.decode();
      const c = document.createElement('canvas');
      c.width = img.width; c.height = img.height;
      const ctx = c.getContext('2d');
      ctx.drawImage(img, 0, 0);
      const d = ctx.getImageData(0, 0, c.width, c.height).data;
      const analyze = (x0, y0, w, h) => {
        const colors = new Set();
        let sum = 0, sum2 = 0, n = 0;
        for (let y = y0; y < y0 + h; y += 4)
          for (let x = x0; x < x0 + w; x += 4) {
            const i = (y * c.width + x) * 4;
            const v = d[i] + d[i + 1] + d[i + 2];
            colors.add((d[i] >> 4) + ',' + (d[i + 1] >> 4) + ',' + (d[i + 2] >> 4));
            sum += v; sum2 += v * v; n++;
          }
        const mean = sum / n;
        return { colors: colors.size, sd: Math.round(Math.sqrt(sum2 / n - mean * mean)) };
      };
      return {
        w: img.width, h: img.height,
        whole: analyze(0, 0, c.width, c.height),
        right: analyze(Math.floor(c.width * 0.45), 0, Math.floor(c.width * 0.55), c.height),
        bottom: analyze(0, Math.floor(c.height * 0.6), c.width, Math.floor(c.height * 0.4)),
      };
    }, url);
    console.log(
      `${dir}/${f} ${stats.w}x${stats.h} size=${Math.round(statSync(file).size / 1024)}KB ` +
      `whole(colors=${stats.whole.colors},sd=${stats.whole.sd}) ` +
      `right(colors=${stats.right.colors},sd=${stats.right.sd}) ` +
      `bottom(colors=${stats.bottom.colors},sd=${stats.bottom.sd})`,
    );
  }
}
await b.close();
