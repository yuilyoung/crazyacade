/** Build the web assets for a trusted WebView or separate static website. */
import { parseArgs } from 'node:util';
import { execFileSync } from 'node:child_process';
import { copyFile, mkdir, realpath, stat, writeFile } from 'node:fs/promises';
import { dirname, join, basename, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkedOrigin } from '../Server/public/game-endpoints.js';

const root = fileURLToPath(new URL('../', import.meta.url));
const source = join(root, 'Server/public');
const { values } = parseArgs({ options: {
  out: { type: 'string' }, api: { type: 'string' }, socket: { type: 'string' },
  public: { type: 'string' }, 'email-return': { type: 'string' },
  'local-test': { type: 'boolean' }, 'browser-web': { type: 'boolean' }
} });
if (!values.out || !values.api || !values.socket || !values.public) {
  throw new Error('Required: --out NEW_DIRECTORY --api HTTPS_ORIGIN --socket WSS_ORIGIN --public HTTPS_ORIGIN [--email-return HTTPS_ORIGIN] [--browser-web] [--local-test]');
}
const settings = {
  apiOrigin: checkedOrigin(values.api), socketOrigin: checkedOrigin(values.socket, 'wss:'),
  publicOrigin: checkedOrigin(values.public), emailReturnOrigin: checkedOrigin(values['email-return'] ?? values.public)
};
for (const value of Object.values(settings)) {
  const url = new URL(value);
  const local = ['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname);
  if (local !== Boolean(values['local-test'])) throw new Error('Use --local-test only with all-loopback origins');
}
if (values['browser-web']) settings.installInBrowser = true;

// Include only tracked game assets. Refuse to overwrite an existing output or nest it in Server/public.
const output = join(await realpath(dirname(resolve(values.out))), basename(resolve(values.out)));
if (output === source || output.startsWith(source + sep)) throw new Error('Choose an output outside Server/public');
const assets = execFileSync('git', ['ls-files', '-z', '--', 'Server/public/'], { cwd: root, encoding: 'utf8' })
  .split('\0').filter(Boolean);
if (!assets.includes('Server/public/index.html') || !assets.includes('Server/public/game-endpoints.js')) {
  throw new Error('A complete tracked game checkout is required');
}
const vendor = join(root, 'Server/node_modules/@google/model-viewer');
await stat(join(vendor, 'dist/model-viewer.min.js'));
await mkdir(output);
for (const file of assets) {
  if (file === 'Server/public/deployment.js') continue;
  const path = join(root, file);
  if ((await realpath(path)) !== path || !/\.(?:js|css|html|webmanifest|glb|png|svg|webp|wav)$/.test(file)) {
    throw new Error('Review the asset list before packaging ' + file);
  }
  const target = join(output, file.slice('Server/public/'.length));
  await mkdir(dirname(target), { recursive: true });
  await copyFile(path, target);
}
await mkdir(join(output, 'vendor'), { recursive: true });
await copyFile(join(vendor, 'dist/model-viewer.min.js'), join(output, 'vendor/model-viewer.js'));
await copyFile(join(vendor, 'LICENSE'), join(output, 'vendor/model-viewer-LICENSE.txt'));
await writeFile(join(output, 'deployment.js'),
  'export const PACKAGED_DEPLOYMENT = Object.freeze(' + JSON.stringify(settings) + ');\n', { flag: 'wx' });
console.log(JSON.stringify({ target: 'web-assets', localTest: Boolean(values['local-test']), files: assets.length + 2 }));
