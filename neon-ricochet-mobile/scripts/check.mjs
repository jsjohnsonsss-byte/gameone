#!/usr/bin/env node
/**
 * Статические проверки проекта. Без зависимостей.
 * Запуск: npm run check
 */
import { readFile, stat } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const PROJ = resolve(HERE, '..');
const REPO = resolve(PROJ, '..');

const GAME_FILES = ['index.html', 'entities.js', 'audio.js', 'game.js'];
const EXPECTED_ORDER = ['entities.js', 'audio.js', 'game.js'];

let failures = 0;

function pass(msg) {
  console.log('  \u2713 ' + msg);
}

function warn(msg) {
  console.log('  \u26a0 ' + msg);
}

function fail(msg) {
  failures += 1;
  console.error('  \u2717 ' + msg);
}

function expect(cond, msg) {
  if (cond) {
    pass(msg);
  } else {
    fail(msg);
  }
  return cond;
}

async function main() {
  console.log('Исходники игры:');
  for (const name of GAME_FILES) {
    try {
      const s = await stat(join(REPO, name));
      expect(s.isFile() && s.size > 200, name + ' — ' + s.size + ' байт');
    } catch (err) {
      fail(name + ' не найден в корне репозитория');
    }
  }

  console.log('\nindex.html:');
  let html = '';
  try {
    html = await readFile(join(REPO, 'index.html'), 'utf8');
  } catch (err) {
    fail('index.html не читается: ' + err.message);
  }

  const sources = Array.from(html.matchAll(/<script[^>]*\bsrc\s*=\s*["']([^"']+)["']/g))
    .map((m) => m[1]);

  expect(
    sources.length === EXPECTED_ORDER.length &&
      EXPECTED_ORDER.every((f, i) => sources[i] === f),
    'порядок скриптов: ' + (sources.length ? sources.join(' → ') : 'не найдены')
  );

  expect(
    !/type\s*=\s*["']module["']/.test(html),
    'нет <script type="module"> (движок рассчитан на IIFE-порядок)'
  );

  expect(
    !/(?:src|href)\s*=\s*["']https?:\/\//.test(html),
    'нет внешних http(s)-ресурсов (игра работает офлайн)'
  );

  expect(
    html.includes('id="game"'),
    'canvas#game присутствует'
  );

  console.log('\nКонфигурация сборки:');
  let config = null;
  try {
    config = JSON.parse(await readFile(join(PROJ, 'capacitor.config.json'), 'utf8'));
  } catch (err) {
    fail('capacitor.config.json не читается: ' + err.message);
  }

  if (config) {
    expect(
      typeof config.appId === 'string' && config.appId.split('.').length >= 2,
      'appId = ' + config.appId
    );
    expect(config.webDir === 'www', 'webDir = ' + config.webDir);
    expect(
      typeof config.appName === 'string' && config.appName.length > 0,
      'appName = ' + config.appName
    );

    if (/^com\.example\./.test(String(config.appId))) {
      warn('appId из зарезервированного com.example.* — замените перед публикацией в Play');
    }
  }

  let pkg = null;
  try {
    pkg = JSON.parse(await readFile(join(PROJ, 'package.json'), 'utf8'));
  } catch (err) {
    fail('package.json не читается: ' + err.message);
  }

  if (pkg) {
    const required = ['sync:web', 'check', 'smoke', 'test', 'dev', 'android:prepare', 'android:sync'];
    const scripts = pkg.scripts || {};
    const absent = required.filter((s) => typeof scripts[s] !== 'string');
    expect(absent.length === 0, absent.length === 0
      ? 'все npm-скрипты на месте (' + required.length + ')'
      : 'нет npm-скриптов: ' + absent.join(', '));
  }

  if (failures > 0) {
    console.error('\n✗ Проверки не пройдены: ' + failures);
    process.exit(1);
  }
  console.log('\n✓ Все проверки пройдены');
}

main().catch((err) => {
  console.error('✗ Непредвиденная ошибка: ' + (err && err.stack ? err.stack : err));
  process.exit(1);
});