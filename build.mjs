import { build } from 'esbuild';
import { mkdir, copyFile, readFile, writeFile } from 'node:fs/promises';
await mkdir('dist/public', { recursive: true });
const client = { entryPoints: { game: 'src/client/main.ts' }, bundle: true, minify: true, format: 'iife', target: 'es2022', logLevel: 'warning' };
await build({ ...client, outdir: 'dist/public', define: { SOLO_ONLY: 'false' } });
await build({ entryPoints: { game: 'src/client/game.css' }, bundle: true, minify: true, outdir: 'dist/public', loader: { '.woff2': 'dataurl', '.woff': 'empty' }, logLevel: 'warning' });
await copyFile('src/client/index.html', 'dist/public/index.html');
await build({ entryPoints: ['src/server/index.ts'], bundle: true, platform: 'node', format: 'esm', outfile: 'dist/server.mjs', target: 'node20', logLevel: 'warning', banner: { js: "import{createRequire}from'module';const require=createRequire(import.meta.url);" } });
// One file that plays offline against bots
await build({ ...client, outfile: 'dist/solo.js', define: { SOLO_ONLY: 'true' } });
const js = (await readFile('dist/solo.js', 'utf8')).replaceAll('</script', '<\\/script'), css = await readFile('dist/public/game.css', 'utf8'), html = await readFile('src/client/index.html', 'utf8');
await writeFile('dist/practice.html', html.replace('<link rel="stylesheet" href="game.css">', () => `<style>${css}</style>`).replace('<script src="game.js"></script>', () => `<script>${js}</script>`));
console.log('Built. Run: npm start');
