import { build } from 'esbuild';
import { cpSync, rmSync, mkdirSync } from 'node:fs';
rmSync('www', { recursive: true, force: true });
mkdirSync('www');
cpSync('web', 'www', { recursive: true });
await build({ entryPoints: ['src/shim.js'], bundle: true, minify: true, format: 'iife', target: ['chrome90'], outfile: 'www/shim.js' });
console.log('www listo');
