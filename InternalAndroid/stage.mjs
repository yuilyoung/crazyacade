/** Generate a fresh, local-only Capacitor project. Never edits the web source or signs a release. */
import { execFileSync } from 'node:child_process';
import { X509Certificate } from 'node:crypto';
import { copyFile, cp, mkdir, mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

const root = import.meta.dirname;
const ca = await readFile(process.argv[2] || '', 'utf8');
if (!/^-----BEGIN CERTIFICATE-----[A-Za-z0-9+/=\r\n]+-----END CERTIFICATE-----\s*$/.test(ca))
  throw Error('Expected only the local test server public CA certificate');
const cert = new X509Certificate(ca);
if (!cert.ca || cert.subject !== 'CN=PopPop ephemeral debug CA' || Date.parse(cert.validTo) <= Date.now())
  throw Error('Use a fresh public CA from apk-loopback.mjs');
await mkdir(join(root, 'work'), { recursive: true });
const cwd = await mkdtemp(join(root, 'work', 'build-'));
for (const file of ['package.json', 'capacitor.config.json']) await copyFile(join(root, file), join(cwd, file));
const run = (cmd, args) => execFileSync(cmd, args, { cwd, stdio: 'inherit' });
run(process.execPath, [
  join(root, '../scripts/build-packaged-ui.mjs'), '--out', 'www', '--local-test',
  '--api', 'https://127.0.0.1:44103', '--socket', 'wss://127.0.0.1:44103',
  '--public', 'https://127.0.0.1:44104', '--email-return', 'https://127.0.0.1:44105'
]);
async function change(file, edits) {
  const path = join(cwd, file);
  let data = await readFile(path, 'utf8');
  for (const [before, after] of edits) {
    if (data.split(before).length !== 2) throw Error('Review changed template: ' + file);
    data = data.replace(before, after);
  }
  await writeFile(path, data);
}
await change('www/index.html', [
  ['viewport-fit=cover', 'viewport-fit=contain'],
  ['<head>', `<head>
  <meta http-equiv="Content-Security-Policy" content="connect-src 'self' https://127.0.0.1:44103 wss://127.0.0.1:44103 blob: data:; object-src 'none'; frame-src 'none'; form-action 'none'; base-uri 'none'">`]
]);
run(join(root, 'node_modules/.bin/cap'), ['add', 'android']);
const android = join(cwd, 'android');
const src = join(android, 'app/src');
await cp(join(root, 'template/debug'), join(src, 'debug'), { recursive: true });
await mkdir(join(src, 'debug/res/raw'));
await writeFile(join(src, 'debug/res/raw/apk_debug_ca.pem'), ca);
await copyFile(join(root, 'template/MainActivity.java'), join(src, 'main/java/test/poppop/arena/internal/MainActivity.java'));
await change('android/app/src/main/AndroidManifest.xml', [
  ['android:allowBackup="true"', 'android:allowBackup="false" android:usesCleartextTraffic="false"']
]);
await change('android/build.gradle', [["classpath 'com.google.gms:google-services:4.4.4'", '']]);
await change('android/app/build.gradle', [
  ["apply plugin: 'com.android.application'", `apply plugin: 'com.android.application'

androidComponents {
    beforeVariants(selector().all()) { v -> v.enable = v.buildType == 'debug' }
}`]
]);
await change('android/gradle/wrapper/gradle-wrapper.properties', [
  ['gradle-8.14.3-all.zip', 'gradle-8.14.3-bin.zip'],
  ['networkTimeout=10000', 'networkTimeout=90000\ndistributionSha256Sum=bd71102213493060956ec229d946beee57158dbd89d0e62b91bca0fa2c5f3531']
]);
console.log(android);
