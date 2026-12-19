// DF: module: game.js — main loop, state, screens, localStorage, navigation
// Основной модуль: состояние, цикл, навигация, рендеринг, управление
import * as Canvas from './canvas.js';
import * as Input from './input.js';
import * as Ship from './ship.js';
import * as BlackHole from './blackhole.js';
import * as Meteor from './meteor.js';
import * as UI from './ui.js';

const STORAGE_KEY_LOST = 'df_lost_total';
const STORAGE_KEY_BEST = 'df_best_time';

const GAME = {
  state: 'MENU', // MENU | PLAYING | PAUSED | GAMEOVER
  heroNum: 1,
  lostTotal: parseInt(localStorage.getItem(STORAGE_KEY_LOST) || '0', 10),
  bestTime: parseFloat(localStorage.getItem(STORAGE_KEY_BEST) || '0') || 0,
  runStartTime: 0,
  runElapsed: 0,
  gravityFactor: 1.0,
  gravityGrowth: 0.02, // +2% в секунду
  meteorSpawnRate: 1.0, // множитель
  pauseResumeAt: 0,
  pauseCountdown: 3,
  controlLostUntil: 0,
  touchId: null,
  joystickActive: false,
};

function saveData() {
  localStorage.setItem(STORAGE_KEY_LOST, String(GAME.lostTotal));
  localStorage.setItem(STORAGE_KEY_BEST, String(GAME.bestTime));
}

function startRun() {
  GAME.heroNum = GAME.lostTotal + 1;
  GAME.runStartTime = performance.now();
  GAME.runElapsed = 0;
  GAME.gravityFactor = 1.0;
  GAME.meteorSpawnRate = 1.0;
  GAME.controlLostUntil = 0;
  GAME.pauseResumeAt = 0;
  GAME.pauseCountdown = 0;
  GAME.touchId = null;
  GAME.joystickActive = false;
  Ship.reset();
  BlackHole.reset();
  Meteor.reset();
  UI.showGame();
  GAME.state = 'PLAYING';
}

function endRun() {
  const elapsed = (performance.now() - GAME.runStartTime) / 1000;
  if (elapsed > GAME.bestTime) {
    GAME.bestTime = elapsed;
  }
  GAME.lostTotal += 1;
  saveData();
  UI.showGameOver(GAME.heroNum, elapsed, GAME.lostTotal, GAME.bestTime);
  GAME.state = 'GAMEOVER';
}

function update(dt, t) {
  if (GAME.state === 'PLAYING') {
    GAME.runElapsed += dt;
    GAME.gravityFactor += GAME.gravityGrowth * dt;
    GAME.meteorSpawnRate += 0.05 * dt;
    BlackHole.update(dt, t);
    Meteor.update(dt, t, GAME.gravityFactor, GAME.meteorSpawnRate);
    Ship.update(dt, t, GAME.gravityFactor, GAME.controlLostUntil > t);
    if (Ship.checkBlackHoleCollision()) {
      endRun();
      return;
    }
    if (Ship.checkMeteorCollision()) {
      GAME.controlLostUntil = t + 1.5;
      UI.showControlLost(1.5);
    }
  } else if (GAME.state === 'PAUSED') {
    if (GAME.pauseResumeAt > 0 && t >= GAME.pauseResumeAt) {
      GAME.pauseResumeAt = 0;
      GAME.state = 'PLAYING';
      UI.hideCountdown();
    }
  }
}

function handleInput(e) {
  if (GAME.state !== 'PLAYING') return;
  const rect = Canvas.getCanvasRect();
  const touches = e.changedTouches || [e];
  for (let i = 0; i < touches.length; i++) {
    const touch = touches[i];
    const id = touch.identifier;
    const x = touch.clientX - rect.left;
    const y = touch.clientY - rect.top;
    const btnRect = UI.getPauseButtonRect();
    if (x >= btnRect.x && x <= btnRect.x + btnRect.w && y >= btnRect.y && y <= btnRect.y + btnRect.h) {
      continue;
    }
    if (e.type === 'touchstart' || e.type === 'mousedown') {
      if (GAME.touchId === null) {
        GAME.touchId = id;
        GAME.joystickActive = true;
        Input.setJoystick(x, y);
      }
    } else if (e.type === 'touchmove' || e.type === 'mousemove') {
      if (GAME.touchId === id && GAME.joystickActive) {
        Input.setJoystick(x, y);
      }
    } else if (e.type === 'touchend' || e.type === 'touchcancel' || e.type === 'mouseup') {
      if (GAME.touchId === id) {
        GAME.touchId = null;
        GAME.joystickActive = false;
        Input.resetJoystick();
      }
    }
  }
}

function togglePause() {
  if (GAME.state === 'PLAYING') {
    GAME.state = 'PAUSED';
    GAME.pauseResumeAt = performance.now() + 3000;
    UI.showCountdown(3);
  } else if (GAME.state === 'PAUSED') {
    GAME.pauseResumeAt = performance.now() + 3000;
    UI.showCountdown(3);
  }
}

export function init() {
  Canvas.init();
  Input.init();
  Ship.init();
  BlackHole.init();
  Meteor.init();
  UI.init();
  UI.showMenu(GAME.lostTotal, GAME.bestTime);
  saveData();
  window.addEventListener('resize', () => Canvas.resize());
  window.addEventListener('orientationchange', () => {
    setTimeout(() => Canvas.resize(), 100);
  });
  Canvas.getCanvas().addEventListener('touchstart', handleInput, { passive: false });
  Canvas.getCanvas().addEventListener('touchmove', handleInput, { passive: false });
  Canvas.getCanvas().addEventListener('touchend', handleInput, { passive: false });
  Canvas.getCanvas().addEventListener('touchcancel', handleInput, { passive: false });
  Canvas.getCanvas().addEventListener('mousedown', handleInput);
  Canvas.getCanvas().addEventListener('mousemove', handleInput);
  Canvas.getCanvas().addEventListener('mouseup', handleInput);
  UI.getPauseButton().addEventListener('click', togglePause);
  UI.getStartButton().addEventListener('click', () => {
    startRun();
  });
  UI.getRestartButton().addEventListener('click', () => {
    startRun();
  });
  UI.getMenuButton().addEventListener('click', () => {
    UI.showMenu(GAME.lostTotal, GAME.bestTime);
    GAME.state = 'MENU';
  });
  window.addEventListener('visibilitychange', () => {
    if (document.hidden && GAME.state === 'PLAYING') {
      togglePause();
    }
  });
}

export function loop(t) {
  const dt = Math.min((t - (loop.lastT || t)) / 1000, 0.05);
  loop.lastT = t;
  update(dt, t);
  Canvas.clear();
  BlackHole.draw();
  Meteor.draw();
  Ship.draw();
  Input.draw();
  UI.draw();
  requestAnimationFrame(loop);
}

loop.lastT = 0;
requestAnimationFrame(loop);