/**
 * Rebuild Omni-Group-Tech-machinery.mp4 from live omnigrouptech.com screenshots.
 * Requires ffmpeg on PATH.
 */
import { execFileSync } from 'child_process';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ffmpeg =
  process.env.FFMPEG_PATH ||
  'C:\\Users\\Marko Kosic\\AppData\\Local\\Microsoft\\WinGet\\Packages\\Gyan.FFmpeg_Microsoft.Winget.Source_8wekyb3d8bbwe\\ffmpeg-9.0.2-full_build\\bin\\ffmpeg.exe';

const sequence = [
  { file: 'real-01-home.png', dur: 5 },
  { file: 'real-06-omi.png', dur: 6 },
  { file: 'real-04-products.png', dur: 6 },
  { file: 'real-02-pricing.png', dur: 6 },
  { file: 'real-03-solutions.png', dur: 5 },
  { file: 'real-05-live-site.png', dur: 7 },
  { file: 'real-06-omi.png', dur: 5 },
  { file: 'real-01-home.png', dur: 5 },
];

const vf =
  'scale=1920:1080:force_original_aspect_ratio=decrease,pad=1920:1080:(ow-iw)/2:(oh-ih)/2:color=0x0a0d11,format=yuv420p';

const clipPaths = [];
for (let i = 0; i < sequence.length; i++) {
  const { file, dur } = sequence[i];
  const src = path.join(__dirname, file);
  if (!fs.existsSync(src)) throw new Error(`missing ${src}`);
  const clip = path.join(__dirname, `real-clip-${String(i + 1).padStart(2, '0')}.mp4`);
  console.log('encode', file, '→', path.basename(clip), `${dur}s`);
  execFileSync(
    ffmpeg,
    [
      '-y',
      '-loop',
      '1',
      '-t',
      String(dur),
      '-i',
      src,
      '-vf',
      vf,
      '-r',
      '30',
      '-c:v',
      'libx264',
      '-pix_fmt',
      'yuv420p',
      '-tune',
      'stillimage',
      clip,
    ],
    { stdio: 'inherit' },
  );
  clipPaths.push(clip);
}

const listFile = path.join(__dirname, 'real-frames.txt');
fs.writeFileSync(
  listFile,
  clipPaths.map((p) => `file '${p.replace(/\\/g, '/')}'`).join('\n') + '\n',
  'utf8',
);

const out = path.join(__dirname, 'Omni-Group-Tech-machinery.mp4');
console.log('concat →', out);
execFileSync(
  ffmpeg,
  ['-y', '-f', 'concat', '-safe', '0', '-i', listFile, '-c', 'copy', out],
  { stdio: 'inherit' },
);

const st = fs.statSync(out);
console.log('DONE', out, `${(st.size / 1e6).toFixed(1)} MB`);
