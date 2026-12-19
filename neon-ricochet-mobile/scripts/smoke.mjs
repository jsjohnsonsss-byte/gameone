#!/usr/bin/env node
/**
 * Headless smoke-тест движка: загружает три скрипта в vm-контекст с заглушками
 * document / canvas / localStorage и прогоняет реальную игровую логику.
 * Запуск: npm run smoke
 */
import { readFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';

const HERE = dirname(fileURLToPath(import.meta.url));
const PROJ = resolve(HERE, '..');
const REPO = resolve(PROJ, '..');

const FILES = ['entities.js', 'audio.js', 'game.js'];

let failures = 0;

function pass(msg) {
  console.log('  \u2713 ' + msg);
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

/* ---------------- Заглушка 2D-контекста ---------------- */
function makeGradient() {
  return { addColorStop() {} };
}

function makeCtx() {
  const store = {};
  const numeric = {
    globalAlpha: 1,
    lineWidth: 1,
    shadowBlur: 0,
    lineDashOffset: 0
  };
  const factories = {
    createLinearGradient: makeGradient,
    createRadialGradient: makeGradient,
    createConicGradient: makeGradient,
    createPattern: () => null,
    measureText: () => ({ width: 0 })
  };

  return new Proxy(store, {
    get(target, prop) {
      if (prop in target) return target[prop];
      if (prop in factories) return factories[prop];
      if (prop in numeric) return numeric[prop];
      if (typeof prop === 'symbol') return undefined;
      return () => undefined;
    },
    set(target, prop, value) {
      target[prop] = value;
      return true;
    },
    has() {
      return true;
    }
  });
}

const ctx = makeCtx();

/* ---------------- Заглушка DOM ---------------- */
const nodes = new Map();

function makeClassList() {
  const set = new Set();
  return {
    add(c) {
      set.add(c);
    },
    remove(c) {
      set.delete(c);
    },
    contains(c) {
      return set.has(c);
    },
    toggle(c) {
      if (set.has(c)) {
        set.delete(c);
        return false;
      }
      set.add(c);
      return true;
    }
  };
}

function getNode(id) {
  if (nodes.has(id)) return nodes.get(id);
  const node = {
    id: id,
    textContent: '',
    width: 0,
    height: 0,
    style: {},
    classList: makeClassList(),
    addEventListener() {},
    removeEventListener() {},
    getContext() {
      return ctx;
    },
    getBoundingClientRect() {
      return { left: 0, top: 0, right: 360, bottom: 640, width: 360, height: 640, x: 0, y: 0 };
    },
    setAttribute() {},
    removeAttribute() {},
    appendChild() {},
    focus() {}
  };
  nodes.set(id, node);
  return node;
}

const documentStub = {
  readyState: 'complete',
  hidden: false,
  visibilityState: 'visible',
  addEventListener() {},
  removeEventListener() {},
  getElementById(id) {
    return getNode(id);
  },
  querySelector() {
    return null;
  },
  querySelectorAll() {
    return [];
  },
  createElement(tag) {
    return getNode('created:' + tag);
  }
};

/* ---------------- Заглушка localStorage ---------------- */
const store = new Map();
const localStorageStub = {
  getItem(k) {
    return store.has(k) ? store.get(k) : null;
  },
  setItem(k, v) {
    store.set(k, String(v));
  },
  removeItem(k) {
    store.delete(k);
  },
  clear() {
    store.clear();
  },
  key(i) {
    return Array.from(store.keys())[i] || null;
  },
  get length() {
    return store.size;
  }
};

/* ---------------- Контекст ---------------- */
const sandbox = {
  console: console,
  document: documentStub,
  localStorage: localStorageStub,
  navigator: { userAgent: 'node-smoke' },
  innerWidth: 360,
  innerHeight: 640,
  devicePixelRatio: 2,
  addEventListener() {},
  removeEventListener() {},
  requestAnimationFrame() {
    return 1;
  },
  cancelAnimationFrame() {},
  setTimeout() {
    return 0;
  },
  clearTimeout() {},
  setInterval() {
    return 0;
  },
  clearInterval() {}
};

sandbox.window = sandbox;
sandbox.globalThis = sandbox;

const context = vm.createContext(sandbox);

/* ---------------- Загрузка игры ---------------- */
async function loadGame() {
  for (const name of FILES) {
    const path = join(REPO, name);
    const code = await readFile(path, 'utf8');
    vm.runInContext(code, context, { filename: name });
  }
}

/* ---------------- Сценарии ---------------- */
function runScenarios() {
  const NG = sandbox.NeonGame;
  expect(!!NG, 'window.NeonGame создан');

  const modules = (NG && NG.modules) || {};
  expect(modules.entities === '1.0', 'entities.js зарегистрирован (modules.entities)');
  expect(modules.audio === '1.0', 'audio.js зарегистрирован (modules.audio)');
  expect(modules.engine === '1.0', 'game.js зарегистрировал движок (modules.engine)');

  expect(!!(NG && NG.Entities), 'window.NeonGame.Entities доступен');
  expect(!!(NG && NG.Synth), 'window.NeonGame.Synth доступен');

  const E = NG && NG.Engine;
  if (!E) {
    fail('window.NeonGame.Engine отсутствует — дальнейшие сценарии пропущены');
    return;
  }

  expect(E.state === 'menu', 'стартовое состояние = menu');
  expect(E.W > 0 && E.H > 0, 'канвас инициализирован: ' + Math.round(E.W) + '×' + Math.round(E.H));

  /* --- старт игры --- */
  E.startGame();
  expect(E.state === 'playing', 'startGame() → playing');
  expect(E.balls.length === 1, 'на старте один шар');
  expect(E.crystals.length >= 3, 'кристаллов на поле: ' + E.crystals.length);
  expect(E.shield === 1, 'щит на старте = 1');

  /* --- 600 кадров физики --- */
  let crash = null;
  try {
    for (let i = 0; i < 600; i++) {
      E.update(1 / 60);
      E.render();
    }
  } catch (err) {
    crash = err;
  }
  expect(crash === null, '600 кадров update+render без исключений' + (crash ? ': ' + crash.message : ''));
  expect(E.state === 'playing' || E.state === 'over', 'состояние осталось валидным: ' + E.state);

  /* --- кристалл и комбо --- */
  E.startGame();
  const scoreBefore = E.score;
  const comboBefore = E.combo;
  if (E.crystals.length > 0) {
    E.destroyCrystal(0);
    expect(E.score > scoreBefore, 'сломанный кристалл увеличил счёт: ' + scoreBefore + ' → ' + E.score);
    expect(E.combo > comboBefore, 'комбо выросло: x' + comboBefore + ' → x' + E.combo);
  } else {
    fail('нет кристаллов для проверки destroyCrystal');
  }

  /* --- бонусы --- */
  const shieldBefore = E.shield;
  E.applyBonus('shield');
  expect(E.shield >= shieldBefore, 'бонус «щит» обработан: ' + shieldBefore + ' → ' + E.shield);

  E.applyBonus('wide');
  expect(E.wideTimer > 0, 'бонус «широкая платформа» включён на ' + E.wideTimer.toFixed(1) + ' c');

  const ballsBefore = E.balls.length;
  E.applyBonus('multi');
  expect(E.balls.length >= ballsBefore, 'бонус «мульти-шар»: шаров ' + ballsBefore + ' → ' + E.balls.length);
  expect(E.balls.length <= 6, 'лимит шаров не превышен: ' + E.balls.length);

  /* --- щит спасает шар --- */
  E.startGame();
  E.shield = 1;
  E.balls.length = 0;
  E.onBallLost();
  expect(E.shield === 0, 'щит израсходован: ' + E.shield);
  expect(E.balls.length === 1, 'шар возвращён в игру');
  expect(E.state === 'playing', 'игра продолжается после потери с щитом');

  /* --- без щита → game over --- */
  E.shield = 0;
  E.balls.length = 0;
  E.onBallLost();
  expect(E.state === 'over', 'падение без щита → game over');
  expect(store.has('neonRicochet.best'), 'рекорд записан в localStorage: ' + store.get('neonRicochet.best'));

  /* --- пауза --- */
  E.startGame();
  E.togglePause();
  expect(E.state === 'paused', 'togglePause() → paused');
  const pausedScore = E.score;
  E.update(1 / 60);
  expect(E.score === pausedScore, 'на паузе счёт не меняется');
  E.togglePause();
  expect(E.state === 'playing', 'togglePause() → playing');

  /* --- вызов update вне игры не должен падать --- */
  E.state = 'over';
  let idleCrash = null;
  try {
    for (let i = 0; i < 30; i++) {
      E.update(1 / 60);
      E.render();
    }
  } catch (err) {
    idleCrash = err;
  }
  expect(idleCrash === null, 'update+render в состоянии over не падают');
}

async function main() {
  console.log('Smoke-тест движка:');
  try {
    await loadGame();
  } catch (err) {
    console.error('  \u2717 загрузка скриптов: ' + (err && err.stack ? err.stack : err));
    process.exit(1);
  }

  runScenarios();

  if (failures > 0) {
    console.error('\n✗ Smoke завершён с ошибками: ' + failures);
    process.exit(1);
  }
  console.log('\n✓ Smoke пройден');
}

main().catch((err) => {
  console.error('✗ Непредвиденная ошибка: ' + (err && err.stack ? err.stack : err));
  process.exit(1);
});