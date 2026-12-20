#!/usr/bin/env node
/**
 * Статические проверки проекта. Без зависимостей.
 * Запуск: npm run check
 *
 * Принцип: проверяем то, что реально ломает сборку/игру, а не косметику.
 * Любой fail печатает фактическое значение, чтобы в логе CI было видно причину.
 */
import { readFile, stat } from 'node:fs/promises';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const PROJ = resolve(HERE, '..');
const REPO = resolve(PROJ, '..');

const GAME_FILES = ['index.html', 'entities.js', 'audio.js', 'game.js'];
const EXPECTED_ORDER = ['entities.js', 'audio.js', 'game.js'];
const REQUIRED_SCRIPTS = ['sync:web', 'check', 'smoke', 'test', 'dev', 'android:prepare', 'android:sync'];

let failures = 0;
let passes = 0;

function pass(msg) {
  passes += 1;
  console.log('  \u2713 ' + msg);
}

function warn(msg) {
  console.log('  \u26a0 ' + msg);
}

function fail(msg) {
  failures += 1;
  console.error('  \u2717 ' + msg);
}

function expect(cond, okMsg, badMsg) {
  if (cond) {
    pass(okMsg);
    return true;
  }
  fail(badMsg === undefined ? okMsg : badMsg);
  return false;
}

/** Ищет атрибут в строке атрибутов тега: "a=1 b='2' c=3". */
function getAttr(attrs, name) {
  const re = new RegExp(
    '\\b' + name + '\\s*=\\s*"([^"]*)"' +
    '|\\b' + name + '\\s*=\\s*\'([^\']*)\'' +
    '|\\b' + name + '\\s*=\\s*([^\\s>]+)',
    'i'
  );
  const m = re.exec(attrs);
  if (!m) return null;
  if (m[1] !== undefined) return m[1];
  if (m[2] !== undefined) return m[2];
  if (m[3] !== undefined) return m[3];
  return null;
}

function isRemote(url) {
  return /^(?:https?:)?\/\//i.test(String(url).trim());
}

function cleanPath(url) {
  return String(url).split('?')[0].split('#')[0].trim();
}

/* ------------------------------- файлы ------------------------------- */
async function checkFiles() {
  console.log('Исходники игры (' + REPO + '):');
  for (const name of GAME_FILES) {
    try {
      const s = await stat(join(REPO, name));
      expect(
        s.isFile() && s.size > 0,
        name + ' — ' + s.size + ' байт',
        name + ' пустой или не является файлом'
      );
    } catch (err) {
      fail(name + ' не найден в корне репозитория (' + REPO + ')');
    }
  }
}

/* ------------------------------ index.html --------------------------- */
function checkHtml(html) {
  const tags = Array.from(html.matchAll(/<script\b([^>]*)>/gi)).map((m) => m[1]);

  const srcs = [];
  let inlineScripts = 0;
  for (const attrs of tags) {
    const src = getAttr(attrs, 'src');
    if (src === null) {
      inlineScripts += 1;
    } else {
      srcs.push(src);
    }
  }

  const remote = srcs.filter(isRemote);
  const local = srcs.filter((s) => !isRemote(s));
  const localBase = local.map((s) => basename(cleanPath(s)));

  const orderOk =
    localBase.length === EXPECTED_ORDER.length &&
    EXPECTED_ORDER.every((f, i) => localBase[i] === f);

  expect(
    orderOk,
    'порядок скриптов: ' + (localBase.join(' \u2192 ') || '\u2014 нет'),
    'порядок скриптов неверный: ' + (localBase.join(' \u2192 ') || '\u2014 нет') +
      ' (ожидалось: ' + EXPECTED_ORDER.join(' \u2192 ') + ')'
  );

  expect(
    remote.length === 0,
    'нет внешних <script src="http(s)://...">',
    'внешние скрипты (игра не запустится офлайн): ' + remote.join(', ')
  );

  expect(
    tags.every((attrs) => String(getAttr(attrs, 'type') || '').toLowerCase() !== 'module'),
    'нет <script type="module"> (движок рассчитан на IIFE-порядок)',
    'найден <script type="module"> — порядок IIFE-модулей нарушится'
  );

  if (inlineScripts > 0) {
    warn('в index.html ' + inlineScripts + ' инлайн-<script>: они выполняются в месте вставки, ' +
      'убедитесь, что не обращаются к NeonGame до game.js');
  }

  expect(/<canvas\b/i.test(html), 'тег <canvas> присутствует', 'тег <canvas> не найден в index.html');

  let canvasId = null;
  for (const m of html.matchAll(/<canvas\b([^>]*)>/gi)) {
    const id = getAttr(m[1], 'id');
    if (id !== null) {
      canvasId = id;
      break;
    }
  }

  expect(
    canvasId !== null,
    'canvas#' + canvasId,
    'у <canvas> нет атрибута id (движок ищет канвас по id)'
  );

  if (canvasId !== null && canvasId !== 'game') {
    warn('canvas id="' + canvasId + '" \u2014 в документации и скриптах фигурирует "game"');
  }

  const external = [];
  for (const m of html.matchAll(/\b(?:src|href)\s*=\s*("([^"]*)"|'([^']*)')/gi)) {
    const value = m[2] !== undefined ? m[2] : m[3];
    if (isRemote(value)) external.push(value);
  }

  expect(
    external.length === 0,
    'нет внешних src/href (офлайн-режим)',
    'внешние ресурсы в разметке: ' + external.join(', ')
  );
}

/* --------------------------- конфигурация ---------------------------- */
async function checkConfig() {
  console.log('\nКонфигурация сборки:');

  let config = null;
  try {
    config = JSON.parse(await readFile(join(PROJ, 'capacitor.config.json'), 'utf8'));
  } catch (err) {
    fail('capacitor.config.json не читается: ' + err.message);
  }

  if (config) {
    const appId = String(config.appId || '');
    expect(
      appId.split('.').length >= 2 && !/\s/.test(appId),
      'appId = ' + appId,
      'некорректный appId в capacitor.config.json: ' + JSON.stringify(config.appId)
    );
    expect(
      config.webDir === 'www',
      'webDir = ' + config.webDir,
      'webDir = ' + JSON.stringify(config.webDir) + ', ожидалось "www"'
    );
    expect(
      typeof config.appName === 'string' && config.appName.length > 0,
      'appName = ' + config.appName,
      'пустой appName в capacitor.config.json'
    );

    if (appId.startsWith('com.example.')) {
      warn('appId из зарезервированного com.example.* \u2014 замените перед публикацией в Play');
    }
    if (config.android && config.android.webContentsDebuggingEnabled === true) {
      warn('android.webContentsDebuggingEnabled = true \u2014 отключите перед релизом');
    }
  }

  let pkg = null;
  try {
    pkg = JSON.parse(await readFile(join(PROJ, 'package.json'), 'utf8'));
  } catch (err) {
    fail('package.json не читается: ' + err.message);
  }

  if (pkg) {
    const scripts = pkg.scripts || {};
    const absent = REQUIRED_SCRIPTS.filter((s) => typeof scripts[s] !== 'string');
    expect(
      absent.length === 0,
      'все npm-скрипты на месте (' + REQUIRED_SCRIPTS.length + ')',
      'нет npm-скриптов: ' + absent.join(', ')
    );
  }
}

/* -------------------------------- main ------------------------------- */
async function main() {
  console.log('Проверки проекта (' + process.version + ', ' + process.platform + ')');
  console.log('Репозиторий: ' + REPO);
  console.log('Обёртка:     ' + PROJ + '\n');

  await checkFiles();

  console.log('\nindex.html:');
  let html = '';
  try {
    html = await readFile(join(REPO, 'index.html'), 'utf8');
  } catch (err) {
    html = '';
  }

  if (html.length > 0) {
    checkHtml(html);
  }

  await checkConfig();

  console.log('\nИтого: ' + passes + ' ok, ' + failures + ' fail');
  if (failures > 0) {
    console.error('\u2717 Проверки не пройдены: ' + failures);
    process.exit(1);
  }
  console.log('\u2713 Все проверки пройдены');
}

main().catch((err) => {
  console.error('\u2717 Непредвиденная ошибка: ' + (err && err.stack ? err.stack : err));
  process.exit(1);
});