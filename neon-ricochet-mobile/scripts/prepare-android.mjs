#!/usr/bin/env node
/**
 * Готовит android/-проект Capacitor к сборке:
 *   1. создаёт android/, если его нет (npx cap add android);
 *   2. ставит portrait-lock в AndroidManifest.xml;
 *   3. подменяет MainActivity.java на версию из android-overlay/ (immersive fullscreen);
 *   4. при NEON_SIGN=1 вставляет signingConfigs.release в app/build.gradle.
 *
 * Запуск: npm run android:prepare
 */
import { access, mkdir, readFile, writeFile } from 'node:fs/promises';
import { spawnSync } from 'node:child_process';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const PROJ = resolve(HERE, '..');

const NPX = process.platform === 'win32' ? 'npx.cmd' : 'npx';
const USE_SHELL = process.platform === 'win32';

const MANIFEST_ACTIVITY = 'android:name=".MainActivity"';

async function exists(path) {
  try {
    await access(path);
    return true;
  } catch (err) {
    return false;
  }
}

function die(message) {
  console.error('✗ ' + message);
  process.exit(1);
}

function step(message) {
  console.log('• ' + message);
}

async function ensureAndroidProject(appConfig) {
  const androidDir = join(PROJ, 'android');

  if (await exists(androidDir)) {
    step('android/ уже существует — пропускаю cap add android');
    return androidDir;
  }

  step('android/ отсутствует → npx cap add android');
  const result = spawnSync(NPX, ['cap', 'add', 'android'], {
    cwd: PROJ,
    stdio: 'inherit',
    shell: USE_SHELL
  });

  if (result.status !== 0 || !(await exists(androidDir))) {
    die('npx cap add android завершился с ошибкой — проверьте @capacitor/android в node_modules');
  }

  step('android/ создан для ' + appConfig.appId);
  return androidDir;
}

async function patchManifest(androidDir) {
  const manifestPath = join(androidDir, 'app', 'src', 'main', 'AndroidManifest.xml');
  let manifest = await readFile(manifestPath, 'utf8');

  if (manifest.includes('android:screenOrientation')) {
    step('portrait-lock уже выставлен');
    return;
  }

  if (!manifest.includes(MANIFEST_ACTIVITY)) {
    die(
      'В AndroidManifest.xml не найдено ' + MANIFEST_ACTIVITY + '.\n' +
      '  Шаблон Capacitor изменился — обновите prepare-android.mjs.'
    );
  }

  manifest = manifest.replace(
    MANIFEST_ACTIVITY,
    MANIFEST_ACTIVITY + '\n            android:screenOrientation="portrait"'
  );

  await writeFile(manifestPath, manifest, 'utf8');
  step('portrait-lock добавлен в AndroidManifest.xml');
}

async function replaceMainActivity(androidDir, appId) {
  const templatePath = join(PROJ, 'android-overlay', 'MainActivity.java.tmpl');
  const template = await readFile(templatePath, 'utf8');

  if (!template.includes('package __PACKAGE__;')) {
    die('android-overlay/MainActivity.java.tmpl не содержит "package __PACKAGE__;"');
  }
  if (!template.includes('extends BridgeActivity')) {
    die('android-overlay/MainActivity.java.tmpl не наследует BridgeActivity');
  }

  const packagePath = appId.replace(/\./g, '/');
  const targetDir = join(androidDir, 'app', 'src', 'main', 'java', packagePath);
  await mkdir(targetDir, { recursive: true });

  const targetPath = join(targetDir, 'MainActivity.java');
  await writeFile(targetPath, template.replace(/__PACKAGE__/g, appId), 'utf8');

  step('MainActivity.java обновлён (package ' + appId + ')');
}

async function applySigning(androidDir) {
  if (process.env.NEON_SIGN !== '1') {
    step('NEON_SIGN не задан — сборка без подписи');
    return;
  }

  const required = ['NEON_STORE_FILE', 'NEON_STORE_PASSWORD', 'NEON_KEY_ALIAS', 'NEON_KEY_PASSWORD'];
  const absent = required.filter((name) => !process.env[name]);
  if (absent.length > 0) {
    die('NEON_SIGN=1, но не заданы переменные: ' + absent.join(', '));
  }

  const gradlePath = join(androidDir, 'app', 'build.gradle');
  let gradle = await readFile(gradlePath, 'utf8');

  if (!/signingConfigs\s*\{/.test(gradle)) {
    const block =
      '\n    signingConfigs {\n' +
      '        release {\n' +
      '            storeFile file(System.getenv("NEON_STORE_FILE"))\n' +
      '            storePassword System.getenv("NEON_STORE_PASSWORD")\n' +
      '            keyAlias System.getenv("NEON_KEY_ALIAS")\n' +
      '            keyPassword System.getenv("NEON_KEY_PASSWORD")\n' +
      '        }\n' +
      '    }\n';

    if (!/\n\s*buildTypes\s*\{/.test(gradle)) {
      die('В app/build.gradle не найден блок buildTypes — шаблон Capacitor изменился.');
    }

    gradle = gradle.replace(/\n(\s*)buildTypes\s*\{/, (match, indent) => block + '\n' + indent + 'buildTypes {');
    step('signingConfigs.release добавлен в app/build.gradle');
  } else {
    step('signingConfigs уже присутствует');
  }

  if (!/signingConfig\s+signingConfigs\.release/.test(gradle)) {
    if (!/buildTypes\s*\{[\s\S]*?release\s*\{/.test(gradle)) {
      die('В app/build.gradle не найден buildTypes.release — шаблон Capacitor изменился.');
    }

    gradle = gradle.replace(
      /(buildTypes\s*\{[\s\S]*?release\s*\{)/,
      '$1\n            signingConfig signingConfigs.release'
    );
    step('buildTypes.release привязан к signingConfigs.release');
  } else {
    step('buildTypes.release уже подписан');
  }

  await writeFile(gradlePath, gradle, 'utf8');
}

async function main() {
  const configPath = join(PROJ, 'capacitor.config.json');
  let config;

  try {
    config = JSON.parse(await readFile(configPath, 'utf8'));
  } catch (err) {
    die('capacitor.config.json не читается: ' + err.message);
  }

  if (typeof config.appId !== 'string' || config.appId.split('.').length < 2) {
    die('Некорректный appId в capacitor.config.json: ' + config.appId);
  }

  const androidDir = await ensureAndroidProject(config);
  await patchManifest(androidDir);
  await replaceMainActivity(androidDir, config.appId);
  await applySigning(androidDir);

  console.log('✓ android/ подготовлен к сборке');
}

main().catch((err) => {
  die(err && err.stack ? err.stack : String(err));
});