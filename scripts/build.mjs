// Build: 1) server va frontend fayllarini sintaksis bo'yicha tekshiradi,
//        2) Neon Realtime brauzer klientini public/vendor/realtime.js ga bundle qiladi.
import { build } from 'esbuild';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const files = [
  ...fs.readdirSync('server').filter((f) => f.endsWith('.js')).map((f) => path.join('server', f)),
  'public/app.js',
];
for (const f of files) execFileSync(process.execPath, ['--check', f], { stdio: 'inherit' });
console.log(`✓ syntax: ${files.length} fayl`);

// Neon Function'ni ham bundle qilib tekshiramiz (deploy'da Neon o'zi bundle qiladi)
await build({ entryPoints: ['functions/expire.ts'], bundle: true, platform: 'node', format: 'esm', write: false, logLevel: 'error' });
console.log('✓ function: functions/expire.ts');

const r = await build({
  entryPoints: ['public/src/realtime-entry.js'],
  outfile: 'public/vendor/realtime.js',
  bundle: true, format: 'esm', platform: 'browser', target: 'es2020', minify: true, metafile: true, logLevel: 'error',
});
const bytes = Object.values(r.metafile.outputs)[0].bytes;
console.log(`✓ bundle: public/vendor/realtime.js (${(bytes / 1024).toFixed(1)} KB)`);
