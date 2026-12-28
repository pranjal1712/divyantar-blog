// Makes every web size of each picture in pictures/ (NAME.jpg, 4:3, 1600px wide or more).
import sharp from 'sharp';
import { readdirSync, mkdirSync, writeFileSync } from 'node:fs';
mkdirSync('public/img', { recursive: true });
const blur = {};
for (const file of readdirSync('pictures').filter((f) => /\.(jpe?g|png)$/i.test(f))) {
  const name = file.replace(/\.\w+$/, ''), src = `pictures/${file}`;
  for (const w of [320, 560, 800, 1200]) await sharp(src).resize(w, w * 0.75).webp({ quality: w > 600 ? 74 : 78, effort: 6 }).toFile(`public/img/${name}-${w}.webp`);
  await sharp(src).resize(1200, 630, { position: 'top' }).jpeg({ quality: 80, mozjpeg: true }).toFile(`public/img/${name}-og.jpg`);
  blur[name] = `data:image/webp;base64,${(await sharp(src).resize(20, 15).webp({ quality: 40 }).toBuffer()).toString('base64')}`;
}
writeFileSync('src/blur.json', JSON.stringify(blur, null, 1));
console.log(Object.keys(blur).length, 'pictures ready');
