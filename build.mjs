import { build } from 'esbuild';
import { cpSync, rmSync, mkdirSync } from 'node:fs';
rmSync('www', { recursive: true, force: true });
mkdirSync('www');
cpSync('web', 'www', { recursive: true });
mkdirSync('www/pdfjs');
for (const f of ['pdf.min.js', 'pdf.worker.min.js']) cpSync('node_modules/pdfjs-dist/legacy/build/' + f, 'www/pdfjs/' + f);
await build({ entryPoints: ['src/shim.js'], bundle: true, minify: true, format: 'iife', target: ['chrome90', 'safari15'], outfile: 'www/shim.js' });
console.log('www listo');
