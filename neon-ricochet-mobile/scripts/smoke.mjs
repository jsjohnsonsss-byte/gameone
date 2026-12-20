#!/usr/bin/env node
/**
 * Headless smoke-тест движка: загружает три скрипта в vm-контекст с заглушками
 * DOM / canvas / AudioContext / localStorage и прогоняет реальную игровую логику.
 * Запуск: npm run smoke
 *
 * Правила:
 *   - каждый сценарий изолирован section(), падение одного не обрывает остальные;
 *   - заглушки намеренно «широкие» (Proxy), чтобы отсутствие браузерного API
 *     давало явную ошибку игрового кода, а не TypeError из теста;
 *   - любой fail печатает фактическое значение.
 */
import { readFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';

const HERE = dirname(fileURLToPath(import.meta.url));
const PROJ = resolve(HERE, '..');
const REPO = resolve(PROJ, '..');

const FILES = ['entities.js', 'audio.js', 'game.js'];
const VIEWPORT = { width: 360, height: 640 };
const DPR = 2;

const ENGINE_METHODS = [
  'startGame',
  'update',
  'render',
  'destroyCrystal',
  'applyBonus',
  'onBallLost',
  'togglePause'
];
const ENGINE_PROPS = [
  'state',
  'score',
  'combo',
  'shield',
  'balls',
  'crystals',
  'wideTimer',
  'W',
  'H'
];

let failures = 0;
let passes = 0;
let canvasNode = null;

/* ------------------------------ отчёт ------------------------------- */
function pass(msg) {
  passes += 1;
  console.log('  \u2713 ' + msg);
}

function fail(msg) {
  failures += 1;
  console.error('  \u2717 ' + msg);
}

function warn(msg) {
  console.log('  \u26a0 ' + msg);
}

function expect(cond, okMsg, badMsg) {
  if (cond) {
    pass(okMsg);
    return true;
  }
  fail(badMsg === undefined ? okMsg : badMsg);
  return false;
}

function describe(err) {
  if (!err) return String(err);
  const head = (err.name || 'Error') + ': ' + (err.message || '');
  const stack = typeof err.stack === 'string' ? err.stack.split('\n') : [];
  const frame = stack.find((line) => line.trim().startsWith('at '));
  return frame ? head + ' \u2190 ' + frame.trim() : head;
}

function section(title, fn) {
  console.log('\n' + title);
  try {
    fn();
  } catch (err) {
    fail('\u00ab' + title + '\u00bb упал: ' + describe(err));
  }
}

/* --------------------------- canvas 2d ------------------------------ */
function makeGradient() {
  return { addColorStop() {} };
}

function makeCtx() {
  const state = {};
  const numeric = {
    globalAlpha: 1,
    lineWidth: 1,
    shadowBlur: 0,
    lineDashOffset: 0,
    miterLimit: 10
  };
  const factories = {
    createLinearGradient: makeGradient,
    createRadialGradient: makeGradient,
    createConicGradient: makeGradient,
    createPattern: () => null,
    measureText: () => ({
      width: 0,
      actualBoundingBoxAscent: 0,
      actualBoundingBoxDescent: 0,
      actualBoundingBoxLeft: 0,
      actualBoundingBoxRight: 0
    }),
    getImageData: () => ({ data: new Uint8ClampedArray(4), width: 1, height: 1 }),
    createImageData: () => ({ data: new Uint8ClampedArray(4), width: 1, height: 1 }),
    getTransform: () => ({ a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 }),
    isPointInPath: () => false,
    isPointInStroke: () => false,
    getLineDash: () => []
  };

  return new Proxy(state, {
    get(target, prop) {
      if (prop in target) return target[prop];
      if (prop === 'canvas') return canvasNode;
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

/* ------------------------------- DOM -------------------------------- */
const nodes = new Map();

function makeClassList() {
  const set = new Set();
  return {
    add(...classes) {
      classes.forEach((c) => set.add(c));
    },
    remove(...classes) {
      classes.forEach((c) => set.delete(c));
    },
    contains(c) {
      return set.has(c);
    },
    toggle(c, force) {
      const want = force === undefined ? !set.has(c) : !!force;
      if (want) set.add(c);
      else set.delete(c);
      return want;
    },
    replace(a, b) {
      if (set.has(a)) {
        set.delete(a);
        set.add(b);
      }
    },
    get length() {
      return set.size;
    },
    toString() {
      return Array.from(set).join(' ');
    }
  };
}

function makeStyle() {
  const own = {};
  return new Proxy(own, {
    get(target, prop) {
      if (prop in target) return target[prop];
      if (prop === 'setProperty') {
        return (key, value) => {
          target[key] = String(value);
        };
      }
      if (prop === 'getPropertyValue') {
        return (key) => (key in target ? String(target[key]) : '');
      }
      if (prop === 'removeProperty') {
        return (key) => {
          const value = target[key];
          delete target[key];
          return value === undefined ? '' : value;
        };
      }
      if (prop === 'cssText') return '';
      if (typeof prop === 'symbol') return undefined;
      return '';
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

function makeNode(id) {
  const node = {
    id: id,
    textContent: '',
    innerHTML: '',
    innerText: '',
    value: '',
    checked: false,
    disabled: false,
    hidden: false,
    width: VIEWPORT.width,
    height: VIEWPORT.height,
    clientWidth: VIEWPORT.width,
    clientHeight: VIEWPORT.height,
    offsetWidth: VIEWPORT.width,
    offsetHeight: VIEWPORT.height,
    scrollWidth: VIEWPORT.width,
    scrollHeight: VIEWPORT.height,
    style: makeStyle(),
    dataset: {},
    attributes: {},
    children: [],
    parentElement: null,
    parentNode: null,
    firstChild: null,
    classList: makeClassList(),
    addEventListener() {},
    removeEventListener() {},
    dispatchEvent() {
      return true;
    },
    getContext(type) {
      return type === '2d' ? ctx : null;
    },
    getBoundingClientRect() {
      return {
        left: 0,
        top: 0,
        right: VIEWPORT.width,
        bottom: VIEWPORT.height,
        width: VIEWPORT.width,
        height: VIEWPORT.height,
        x: 0,
        y: 0
      };
    },
    setAttribute(name, value) {
      this.attributes[name] = String(value);
    },
    getAttribute(name) {
      return name in this.attributes ? this.attributes[name] : null;
    },
    removeAttribute(name) {
      delete this.attributes[name];
    },
    hasAttribute(name) {
      return name in this.attributes;
    },
    appendChild(child) {
      if (child) {
        this.children.push(child);
        child.parentElement = this;
        child.parentNode = this;
      }
      return child;
    },
    insertBefore(child) {
      return this.appendChild(child);
    },
    removeChild(child) {
      const i = this.children.indexOf(child);
      if (i >= 0) this.children.splice(i, 1);
      return child;
    },
    replaceChildren() {},
    contains() {
      return false;
    },
    closest() {
      return null;
    },
    matches() {
      return false;
    },
    querySelector() {
      return null;
    },
    querySelectorAll() {
      return [];
    },
    getElementsByTagName() {
      return [];
    },
    getElementsByClassName() {
      return [];
    },
    focus() {},
    blur() {},
    click() {},
    remove() {},
    cloneNode() {
      return makeNode(id + ':clone');
    },
    requestFullscreen() {
      return Promise.resolve();
    },
    animate() {
      return { cancel() {}, finish() {}, play() {}, pause() {} };
    }
  };
  return node;
}

function getNode(id) {
  if (nodes.has(id)) return nodes.get(id);
  const node = makeNode(id);
  nodes.set(id, node);
  return node;
}

const body = getNode('body');
const documentElement = getNode('html');
const head = getNode('head');

canvasNode = getNode('game');
canvasNode.parentElement = body;
canvasNode.parentNode = body;
body.appendChild(canvasNode);

function resolveSelector(selector) {
  if (typeof selector !== 'string') return null;
  const s = selector.trim();
  const byId = /^#([\w-]+)$/.exec(s);
  if (byId) return getNode(byId[1]);
  const byTag = /^([a-zA-Z][\w-]*)$/.exec(s);
  if (byTag) return getNode('tag:' + byTag[1].toLowerCase());
  const byClass = /^\.([\w-]+)$/.exec(s);
  if (byClass) return getNode('class:' + byClass[1]);
  return getNode('sel:' + s);
}

const documentStub = {
  readyState: 'complete',
  hidden: false,
  visibilityState: 'visible',
  title: 'Neon Ricochet',
  documentElement: documentElement,
  head: head,
  body: body,
  fonts: { ready: Promise.resolve(), add() {}, load: () => Promise.resolve([]) },
  fullscreenElement: null,
  addEventListener() {},
  removeEventListener() {},
  dispatchEvent() {
    return true;
  },
  getElementById(id) {
    return getNode(id);
  },
  querySelector(selector) {
    return resolveSelector(selector);
  },
  querySelectorAll(selector) {
    const node = resolveSelector(selector);
    return node ? [node] : [];
  },
  createElement(tag) {
    return getNode('created:' + tag);
  },
  createElementNS(ns, tag) {
    return getNode('created:' + tag);
  },
  createTextNode() {
    return makeNode('text');
  },
  exitFullscreen() {
    return Promise.resolve();
  },
  hasFocus() {
    return true;
  }
};

/* --------------------------- localStorage --------------------------- */
const store = new Map();
const localStorageStub = {
  getItem(key) {
    return store.has(key) ? store.get(key) : null;
  },
  setItem(key, value) {
    store.set(key, String(value));
  },
  removeItem(key) {
    store.delete(key);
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

/* ----------------------------- AudioContext -------------------------- */
function audioParam(value) {
  const param = { value: value, defaultValue: value, minValue: -3.4e38, maxValue: 3.4e38 };
  const methods = [
    'setValueAtTime',
    'linearRampToValueAtTime',
    'exponentialRampToValueAtTime',
    'setTargetAtTime',
    'setValueCurveAtTime',
    'cancelScheduledValues',
    'cancelAndHoldAtTime'
  ];
  methods.forEach((name) => {
    param[name] = function () {
      return param;
    };
  });
  return param;
}

function audioNode(extra) {
  const node = {
    connect(target) {
      return target;
    },
    disconnect() {},
    start() {},
    stop() {},
    setPeriodicWave() {},
    onended: null
  };
  return Object.assign(node, extra || {});
}

class FakeAudioContext {
  constructor() {
    this.state = 'running';
    this.sampleRate = 48000;
    this.currentTime = 0;
    this.baseLatency = 0.01;
    this.outputLatency = 0.01;
    this.destination = audioNode();
    this.listener = {
      positionX: audioParam(0),
      positionY: audioParam(0),
      positionZ: audioParam(0),
      forwardX: audioParam(0),
      forwardY: audioParam(0),
      forwardZ: audioParam(-1),
      upX: audioParam(0),
      upY: audioParam(1),
      upZ: audioParam(0),
      setPosition() {},
      setOrientation() {}
    };
  }

  resume() {
    this.state = 'running';
    return Promise.resolve();
  }

  suspend() {
    this.state = 'suspended';
    return Promise.resolve();
  }

  close() {
    this.state = 'closed';
    return Promise.resolve();
  }

  createGain() {
    return audioNode({ gain: audioParam(1) });
  }

  createOscillator() {
    return audioNode({
      type: 'sine',
      frequency: audioParam(440),
      detune: audioParam(0),
      setPeriodicWave() {}
    });
  }

  createBiquadFilter() {
    return audioNode({
      type: 'lowpass',
      frequency: audioParam(350),
      detune: audioParam(0),
      Q: audioParam(1),
      gain: audioParam(0)
    });
  }

  createDynamicsCompressor() {
    return audioNode({
      threshold: audioParam(-24),
      knee: audioParam(30),
      ratio: audioParam(12),
      attack: audioParam(0.003),
      release: audioParam(0.25),
      reduction: 0
    });
  }

  createDelay() {
    return audioNode({ delayTime: audioParam(0) });
  }

  createStereoPanner() {
    return audioNode({ pan: audioParam(0) });
  }

  createWaveShaper() {
    return audioNode({ curve: null, oversample: 'none' });
  }

  createConvolver() {
    return audioNode({ buffer: null, normalize: true });
  }

  createAnalyser() {
    return audioNode({
      fftSize: 2048,
      frequencyBinCount: 1024,
      smoothingTimeConstant: 0.8,
      getByteFrequencyData() {},
      getFloatFrequencyData() {},
      getByteTimeDomainData() {},
      getFloatTimeDomainData() {}
    });
  }

  createConstantSource() {
    return audioNode({ offset: audioParam(1) });
  }

  createBufferSource() {
    return audioNode({
      buffer: null,
      loop: false,
      playbackRate: audioParam(1),
      detune: audioParam(0)
    });
  }

  createPeriodicWave() {
    return { __wave: true };
  }

  createBuffer(channels, length, rate) {
    return {
      numberOfChannels: channels,
      length: length,
      sampleRate: rate,
      duration: length / rate,
      getChannelData: () => new Float32Array(length)
    };
  }

  decodeAudioData() {
    return Promise.resolve({
      duration: 0,
      length: 0,
      numberOfChannels: 1,
      sampleRate: 48000,
      getChannelData: () => new Float32Array(0)
    });
  }
}

/* ------------------------------ sandbox ------------------------------ */
const sandbox = {
  console: console,
  document: documentStub,
  localStorage: localStorageStub,
  sessionStorage: localStorageStub,
  navigator: {
    userAgent: 'node-smoke',
    language: 'ru-RU',
    languages: ['ru-RU'],
    maxTouchPoints: 5,
    onLine: false,
    vibrate: () => true
  },
  location: {
    href: 'file:///android_asset/index.html',
    protocol: 'file:',
    host: '',
    hostname: '',
    pathname: '/index.html',
    search: '',
    hash: ''
  },
  performance: { now: () => 0, timeOrigin: 0 },
  innerWidth: VIEWPORT.width,
  innerHeight: VIEWPORT.height,
  outerWidth: VIEWPORT.width,
  outerHeight: VIEWPORT.height,
  devicePixelRatio: DPR,
  screen: {
    width: VIEWPORT.width,
    height: VIEWPORT.height,
    orientation: {
      angle: 0,
      type: 'portrait-primary',
      addEventListener() {},
      removeEventListener() {},
      lock: () => Promise.resolve()
    }
  },
  AudioContext: FakeAudioContext,
  webkitAudioContext: FakeAudioContext,
  ResizeObserver: class {
    observe() {}
    unobserve() {}
    disconnect() {}
  },
  IntersectionObserver: class {
    observe() {}
    unobserve() {}
    disconnect() {}
  },
  MutationObserver: class {
    observe() {}
    disconnect() {}
    takeRecords() {
      return [];
    }
  },
  matchMedia: (query) => ({
    matches: false,
    media: query,
    onchange: null,
    addEventListener() {},
    removeEventListener() {},
    addListener() {},
    removeListener() {}
  }),
  getComputedStyle: () => makeStyle(),
  Image: class {
    constructor() {
      this.onload = null;
      this.onerror = null;
      this.width = 1;
      this.height = 1;
      this._src = '';
    }
    set src(value) {
      this._src = value;
    }
    get src() {
      return this._src;
    }
    addEventListener() {}
    removeEventListener() {}
    decode() {
      return Promise.resolve();
    }
  },
  HTMLElement: class {},
  HTMLCanvasElement: class {},
  HTMLImageElement: class {},
  Element: class {},
  Node: class {},
  Event: class {},
  CustomEvent: class {},
  addEventListener() {},
  removeEventListener() {},
  dispatchEvent() {
    return true;
  },
  requestAnimationFrame() {
    return 1;
  },
  cancelAnimationFrame() {},
  requestIdleCallback() {
    return 1;
  },
  cancelIdleCallback() {},
  setTimeout() {
    return 0;
  },
  clearTimeout() {},
  setInterval() {
    return 0;
  },
  clearInterval() {},
  queueMicrotask() {},
  alert() {},
  confirm: () => false,
  prompt: () => null,
  scrollTo() {},
  focus() {},
  blur() {}
};

sandbox.window = sandbox;
sandbox.self = sandbox;
sandbox.globalThis = sandbox;
sandbox.top = sandbox;
sandbox.parent = sandbox;
sandbox.frames = sandbox;
documentStub.defaultView = sandbox;

const context = vm.createContext(sandbox);

/* ---------------------------- загрузка ------------------------------ */
async function loadGame() {
  for (const name of FILES) {
    const code = await readFile(join(REPO, name), 'utf8');
    vm.runInContext(code, context, { filename: name });
  }
}

/* ---------------------------- сценарии ------------------------------ */
function runScenarios() {
  const NG = sandbox.NeonGame;

  if (!expect(!!NG, 'window.NeonGame создан', 'window.NeonGame не создан — ни один модуль не зарегистрировался')) {
    return;
  }

  section('Регистрация модулей', () => {
    const mods = NG.modules || {};
    ['entities', 'audio', 'engine'].forEach((name) => {
      const value = mods[name];
      expect(
        typeof value === 'string' && value.length > 0,
        'modules.' + name + ' = ' + JSON.stringify(value),
        'modules.' + name + ' не зарегистрирован (сейчас: ' + JSON.stringify(value) + ')'
      );
    });

    expect(!!NG.Entities, 'NeonGame.Entities доступен', 'NeonGame.Entities отсутствует');
    expect(!!NG.Synth, 'NeonGame.Synth доступен', 'NeonGame.Synth отсутствует');
  });

  const E = NG.Engine;
  if (!expect(!!E, 'NeonGame.Engine доступен', 'NeonGame.Engine отсутствует — игровые сценарии пропущены')) {
    return;
  }

  function has(method) {
    if (typeof E[method] === 'function') return true;
    fail('пропуск сценария: ' + method + '() отсутствует в Engine');
    return false;
  }

  section('API движка', () => {
    const missingMethods = ENGINE_METHODS.filter((m) => typeof E[m] !== 'function');
    expect(
      missingMethods.length === 0,
      'методы на месте: ' + ENGINE_METHODS.join(', '),
      'нет методов Engine: ' + missingMethods.join(', ')
    );

    const missingProps = ENGINE_PROPS.filter((p) => !(p in E));
    expect(
      missingProps.length === 0,
      'свойства на месте: ' + ENGINE_PROPS.join(', '),
      'нет свойств Engine: ' + missingProps.join(', ')
    );
  });

  section('Инициализация', () => {
    expect(
      E.state === 'menu',
      'стартовое состояние = menu',
      'стартовое состояние = ' + JSON.stringify(E.state) + ', ожидалось "menu"'
    );
    expect(
      E.W > 0 && E.H > 0,
      'канвас ' + Math.round(E.W) + '\u00d7' + Math.round(E.H),
      'канвас не инициализирован: W=' + E.W + ', H=' + E.H
    );
  });

  section('Старт игры', () => {
    if (!has('startGame')) return;
    E.startGame();

    expect(
      E.state === 'playing',
      'startGame() \u2192 playing',
      'после startGame() state = ' + JSON.stringify(E.state)
    );

    const balls = Array.isArray(E.balls) ? E.balls.length : -1;
    expect(balls === 1, 'на старте один шар', 'на старте шаров: ' + balls);

    const crystals = Array.isArray(E.crystals) ? E.crystals.length : -1;
    expect(crystals >= 3, 'кристаллов на поле: ' + crystals, 'кристаллов меньше трёх: ' + crystals);

    expect(
      typeof E.shield === 'number' && E.shield >= 1,
      'щит на старте = ' + E.shield,
      'щит на старте = ' + JSON.stringify(E.shield) + ', ожидалось >= 1'
    );
  });

  section('600 кадров физики и отрисовки', () => {
    if (!has('startGame') || !has('update') || !has('render')) return;
    E.startGame();

    let crash = null;
    let frame = 0;
    let phase = 'update';

    try {
      for (frame = 0; frame < 600; frame++) {
        phase = 'update';
        E.update(1 / 60);
        phase = 'render';
        E.render();
      }
    } catch (err) {
      crash = { err: err, frame: frame, phase: phase };
    }

    if (crash) {
      fail('кадр ' + crash.frame + ': ' + crash.phase + '() упал \u2192 ' + describe(crash.err));
    } else {
      pass('600 кадров update+render без исключений');
    }

    expect(
      E.state === 'playing' || E.state === 'over',
      'состояние осталось валидным: ' + E.state,
      'неожиданное состояние после 600 кадров: ' + JSON.stringify(E.state)
    );
  });

  section('Кристалл и комбо', () => {
    if (!has('startGame') || !has('destroyCrystal')) return;
    E.startGame();

    if (!Array.isArray(E.crystals) || E.crystals.length === 0) {
      fail('нет кристаллов для проверки destroyCrystal');
      return;
    }

    const scoreBefore = E.score;
    const comboBefore = E.combo;
    E.destroyCrystal(0);

    expect(
      E.score > scoreBefore,
      'счёт вырос: ' + scoreBefore + ' \u2192 ' + E.score,
      'счёт не вырос: ' + scoreBefore + ' \u2192 ' + E.score
    );
    expect(
      E.combo > comboBefore,
      'комбо выросло: x' + comboBefore + ' \u2192 x' + E.combo,
      'комбо не выросло: x' + comboBefore + ' \u2192 x' + E.combo
    );
  });

  section('Бонусы', () => {
    if (!has('applyBonus')) return;

    const shieldBefore = E.shield;
    E.applyBonus('shield');
    expect(
      typeof E.shield === 'number' && E.shield >= shieldBefore,
      'бонус «щит»: ' + shieldBefore + ' \u2192 ' + E.shield,
      'бонус «щит» не сработал: ' + shieldBefore + ' \u2192 ' + E.shield
    );

    E.applyBonus('wide');
    expect(
      typeof E.wideTimer === 'number' && E.wideTimer > 0,
      '«широкая платформа» включена на ' + Number(E.wideTimer).toFixed(1) + ' c',
      'wideTimer = ' + JSON.stringify(E.wideTimer) + ' (ожидалось > 0)'
    );

    const ballsBefore = Array.isArray(E.balls) ? E.balls.length : 0;
    E.applyBonus('multi');
    const ballsAfter = Array.isArray(E.balls) ? E.balls.length : 0;

    expect(
      ballsAfter >= ballsBefore,
      '«мульти-шар»: шаров ' + ballsBefore + ' \u2192 ' + ballsAfter,
      '«мульти-шар» уменьшил число шаров: ' + ballsBefore + ' \u2192 ' + ballsAfter
    );
    expect(
      ballsAfter <= 6,
      'лимит шаров соблюдён: ' + ballsAfter,
      'шаров больше лимита (6): ' + ballsAfter
    );
  });

  section('Щит и game over', () => {
    if (!has('startGame') || !has('onBallLost')) return;

    E.startGame();
    E.shield = 1;
    if (Array.isArray(E.balls)) E.balls.length = 0;
    E.onBallLost();

    expect(E.shield === 0, 'щит израсходован: ' + E.shield, 'щит не израсходован: ' + E.shield);
    const restored = Array.isArray(E.balls) ? E.balls.length : 0;
    expect(restored === 1, 'шар возвращён в игру', 'шар не возвращён: шаров ' + restored);
    expect(
      E.state === 'playing',
      'игра продолжается после потери с щитом',
      'state после потери с щитом: ' + JSON.stringify(E.state)
    );

    E.shield = 0;
    if (Array.isArray(E.balls)) E.balls.length = 0;
    E.onBallLost();

    expect(
      E.state === 'over',
      'падение без щита \u2192 game over',
      'state после падения без щита: ' + JSON.stringify(E.state) + ', ожидалось "over"'
    );

    const keys = Array.from(store.keys());
    expect(
      keys.some((k) => /best|record|high|score/i.test(k)),
      'рекорд записан в localStorage: ' + keys.join(', '),
      'в localStorage нет ключа рекорда (есть: ' + (keys.join(', ') || '\u2014 пусто') + ')'
    );
  });

  section('Пауза', () => {
    if (!has('startGame') || !has('togglePause') || !has('update')) return;

    E.startGame();
    E.togglePause();
    expect(
      E.state === 'paused',
      'togglePause() \u2192 paused',
      'после togglePause() state = ' + JSON.stringify(E.state)
    );

    const pausedScore = E.score;
    E.update(1 / 60);
    expect(
      E.score === pausedScore,
      'на паузе счёт не меняется',
      'на паузе счёт изменился: ' + pausedScore + ' \u2192 ' + E.score
    );

    E.togglePause();
    expect(
      E.state === 'playing',
      'togglePause() \u2192 playing',
      'после повторного togglePause() state = ' + JSON.stringify(E.state)
    );
  });

  section('update+render в состоянии over', () => {
    if (!has('update') || !has('render')) return;

    E.state = 'over';
    let crash = null;
    try {
      for (let i = 0; i < 30; i++) {
        E.update(1 / 60);
        E.render();
      }
    } catch (err) {
      crash = err;
    }

    expect(
      !crash,
      'update+render в over не падают',
      'update+render в over упали \u2192 ' + describe(crash)
    );

    if (sandbox.NeonGame && sandbox.NeonGame.Synth) {
      const synth = sandbox.NeonGame.Synth;
      if (typeof synth.setEnabled === 'function') {
        try {
          synth.setEnabled(false);
          synth.setEnabled(true);
          pass('Synth.setEnabled() переключается без исключений');
        } catch (err) {
          fail('Synth.setEnabled() упал \u2192 ' + describe(err));
        }
      } else {
        warn('Synth.setEnabled() отсутствует — пропущено');
      }
    }
  });
}

/* ------------------------------- main ------------------------------- */
async function main() {
  console.log('Smoke-тест движка (' + process.version + ', ' + process.platform + ')');
  console.log('Репозиторий: ' + REPO);

  try {
    await loadGame();
  } catch (err) {
    console.error('  \u2717 загрузка скриптов: ' + describe(err));
    process.exit(1);
  }

  runScenarios();

  console.log('\nИтого: ' + passes + ' ok, ' + failures + ' fail');
  if (failures > 0) {
    console.error('\u2717 Smoke завершён с ошибками: ' + failures);
    process.exit(1);
  }
  console.log('\u2713 Smoke пройден');
}

main().catch((err) => {
  console.error('\u2717 Непредвиденная ошибка: ' + describe(err));
  process.exit(1);
});