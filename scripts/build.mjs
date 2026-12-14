// Builds dist/CircuitTrack.html: one self-contained file (app + styles + Chart.js + ExcelJS)
// that can be opened directly from disk, emailed to yourself, or hosted anywhere.
import { build } from 'esbuild';
import { readFileSync, writeFileSync, mkdirSync, cpSync } from 'node:fs';

const root = new URL('..', import.meta.url).pathname;
const read = p => readFileSync(root + p, 'utf8');
const safe = js => js.replace(/<\/script/gi, '<\\/script').replace(/<!--/g, '<\\!--');

const out = await build({ entryPoints: [root + 'js/app.js'], bundle: true, format: 'iife', minify: true, write: false, target: ['es2020'], legalComments: 'none' });
let page = read('index.html');
page = page.replace('<link rel="stylesheet" href="css/app.css">', () => `<style>\n${read('css/app.css')}\n</style>`);
page = page.replace('<script src="vendor/chart.umd.min.js" defer></script>', () => `<script>/* Chart.js (MIT) */\n${safe(read('vendor/chart.umd.min.js'))}</script>`);
page = page.replace('<script src="vendor/exceljs.min.js" defer></script>', () => `<script>/* ExcelJS (MIT) */\n${safe(read('vendor/exceljs.min.js'))}</script>`);
page = page.replace('<script src="vendor/supabase.js" defer></script>', () => `<script>/* supabase-js (MIT) */\n${safe(read('vendor/supabase.js'))}</script>`);
page = page.replace('<script type="module" src="js/app.js"></script>', '');
page = page.replace('</body>', () => `<script>\n${safe(out.outputFiles[0].text)}</script>\n</body>`);
mkdirSync(root + 'dist', { recursive: true });
writeFileSync(root + 'dist/CircuitTrack.html', page);
writeFileSync(root + 'dist/index.html', page); // served by Vercel
// Home-screen install + offline support files for the hosted version.
for (const f of ['sw.js', 'manifest.webmanifest']) cpSync(root + f, root + 'dist/' + f);
cpSync(root + 'icons', root + 'dist/icons', { recursive: true });
console.log(`dist/CircuitTrack.html  ${(page.length / 1024).toFixed(0)} KB`);
