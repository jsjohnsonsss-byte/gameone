#!/usr/bin/env node
/**
 * Копирует игру из корня репозитория в www/ — то, что Capacitor кладёт в APK.
 * Запуск: npm run sync:web
 */
import { copyFile, mkdir, rm, stat } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const PROJ = resolve(HERE, '..');
const REPO = resolve(PROJ, '..');
const WWW = join(PROJ, 'www');

const FILES = ['index.html', 'entities.js', 'audio.js', 'game.js'];

async function main() {
  const missing = [];
  for (const name of FILES) {
    try {
      const s = await stat(join(REPO, name));
      if (!s.isFile() || s.size === 0) missing.push(name);
    } catch (err) {
      missing.push(name);
    }
  }

  if (missing.length > 0) {
    throw new Error('Не найдены исходники игры: ' + missing.join(', '));
  }

  await rm(WWW, { recursive: true, force: true });
  await mkdir(WWW, { recursive: true });

  for (const name of FILES) {
    await copyFile(join(REPO, name), join(WWW, name));
  }

  console.log('✓ www/ собрана из ' + FILES.length + ' файлов: ' + FILES.join(', '));
}

main().catch((err) => {
  console.error('✗ ' + err.message);
  process.exit(1);
});