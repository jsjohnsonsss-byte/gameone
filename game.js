/* =============================================================
 *  Neon Ricochet — движок игры (window.NeonGame.Engine)
 *
 *  Зависимости (загружаются ДО этого файла):
 *    - entities.js  → window.NeonGame.Entities + modules.entities
 *    - audio.js     → window.NeonGame.Synth    + modules.audio
 *
 *  Экспортирует:
 *    - window.NeonGame.Engine  → движок игры
 *    - window.NeonGame.modules.engine = '1.0'
 * ============================================================= */

window.NeonGame = window.NeonGame || {};

(function () {
  'use strict';

  const NG = window.NeonGame;
  const M = NG.modules || {};

  /* ---------------- Проверка порядка скриптов ---------------- */
  if (!M.entities) {
    console.error('[NeonGame] Порядок скриптов нарушен: подключите entities.js ДО game.js.');
  }
  if (!M.audio) {
    console.error('[NeonGame] Порядок скриптов нарушен: подключите audio.js ДО game.js.');
  }

  const E = NG.Entities;
  if (!E || !E.Utils) {
    console.error('[NeonGame] Модуль Entities отсутствует — движок не запущен.');
    return;
  }

  /* ---------------- Локальные алиасы ---------------- */
  const U = E.Utils;
  const clamp = U.clamp;
  const rand = U.rand;
  const randInt = U.randInt;
  const lerp = U.lerp;

  /* ---------------- Synth: безопасный fallback ---------------- */
  const NOOP_SYNTH = {
    init: function () {},
    unlock: function () {},
    suspend: function () {},
    setVolume: function () {},
    setEnabled: function () {},
    tone: function () {},
    bounce: function () {},
    paddle: function () {},
    crystal: function () {},
    bonus: function () {},
    turret: function () {},
    shieldHit: function () {},
    lose: function () {},
    over: function () {}
  };

  const Synth = (NG.Synth && typeof NG.Synth.tone === 'function') ? NG.Synth : NOOP_SYNTH;

  /* ---------------- Константы ---------------- */
  const STORAGE_KEY = 'neonRicochet.best';
  const TOP_BOUND = 60;
  const WIDE_DURATION = 8;
  const VERSION = '1.0';

  /* =========================================================
   *  Движок
   * ========================================================= */
  const Engine = {
    version: VERSION,

    canvas: null,
    ctx: null,
    W: 360,
    H: 640,
    dpr: 1,
    topBound: TOP_BOUND,

    state: 'menu',
    score: 0,
    combo: 1,
    best: 0,
    shield: 1,
    shieldMax: 3,

    balls: [],
    crystals: [],
    bonuses: [],
    turrets: [],
    particles: [],

    paddle: null,

    spawnTimer: 0,
    turretTimer: 0,
    wideTimer: 0,
    nextSpeedScore: 100,

    ballR: 8,
    ballSpeed: 420,
    shake: 0,

    lastTime: 0,
    rafId: 0,
    frameBound: null,
    bgGrad: null,
    dom: {},

    /* ---------------- Инициализация ---------------- */
    init: function () {
      this.canvas = document.getElementById('game');
      if (!this.canvas) {
        console.error('[NeonGame] Не найден canvas#game.');
        return;
      }
      this.ctx = this.canvas.getContext('2d');

      this.dom = {
        score: document.getElementById('hudScore'),
        combo: document.getElementById('hudCombo'),
        shieldFill: document.getElementById('shieldFill'),
        btnPause: document.getElementById('btnPause'),
        btnPlay: document.getElementById('btnPlay'),
        btnRetry: document.getElementById('btnRetry'),
        btnResume: document.getElementById('btnResume'),
        overlayStart: document.getElementById('overlayStart'),
        overlayOver: document.getElementById('overlayOver'),
        overlayPause: document.getElementById('overlayPause'),
        finalScore: document.getElementById('finalScore'),
        bestScore: document.getElementById('bestScore'),
        startBest: document.getElementById('startBest')
      };

      this.paddle = {
        x: 0,
        y: 0,
        w: 110,
        baseW: 110,
        h: 14,
        tilt: 0,
        vx: 0,
        targetX: 0
      };

      this.best = this.loadBest();
      if (this.dom.startBest) this.dom.startBest.textContent = String(this.best);

      this.resize();
      window.addEventListener('resize', () => this.resize());
      window.addEventListener('orientationchange', () => {
        setTimeout(() => this.resize(), 200);
      });

      this.bindInput();
      this.bindUI();
      this.updateHUD();

      this.frameBound = (t) => this.frame(t);
      this.rafId = requestAnimationFrame(this.frameBound);
    },

    /* ---------------- Размеры / DPR ---------------- */
    resize: function () {
      const w = Math.max(1, window.innerWidth);
      const h = Math.max(1, window.innerHeight);
      const dpr = Math.min(window.devicePixelRatio || 1, 3);

      this.dpr = dpr;
      this.W = w;
      this.H = h;

      this.canvas.width = Math.round(w * dpr);
      this.canvas.height = Math.round(h * dpr);
      this.canvas.style.width = w + 'px';
      this.canvas.style.height = h + 'px';
      this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

      this.topBound = TOP_BOUND;
      this.ballR = clamp(w * 0.021, 6, 12);
      this.ballSpeed = clamp(h * 0.58, 300, 540);

      this.paddle.baseW = clamp(w * 0.30, 78, 168);
      this.paddle.h = clamp(h * 0.018, 10, 16);
      this.paddle.w = this.wideTimer > 0 ? this.paddle.baseW * 1.4 : this.paddle.baseW;
      this.paddle.y = h - Math.max(72, h * 0.13);
      this.paddle.x = clamp(this.paddle.x || w / 2, this.paddle.w / 2, w - this.paddle.w / 2);
      this.paddle.targetX = this.paddle.x;

      const g = this.ctx.createRadialGradient(w / 2, h * 0.12, 10, w / 2, h * 0.12, h * 0.85);
      g.addColorStop(0, 'rgba(56, 232, 255, 0.13)');
      g.addColorStop(0.5, 'rgba(130, 50, 220, 0.07)');
      g.addColorStop(1, 'rgba(0, 0, 0, 0)');
      this.bgGrad = g;

      for (let i = 0; i < this.balls.length; i++) {
        const b = this.balls[i];
        b.r = this.ballR;
        b.x = clamp(b.x, b.r, w - b.r);
        b.y = clamp(b.y, this.topBound + b.r, h - b.r);
      }
      for (let i = 0; i < this.crystals.length; i++) {
        const c = this.crystals[i];
        c.x = clamp(c.x, c.w / 2, w - c.w / 2);
        c.y = clamp(c.y, this.topBound + c.h / 2, h * 0.46);
      }
    },

    /* ---------------- Ввод ---------------- */
    bindInput: function () {
      const canvas = this.canvas;

      const moveTo = (clientX) => {
        const rect = canvas.getBoundingClientRect();
        const x = clientX - rect.left;
        const half = this.paddle.w / 2;
        this.paddle.targetX = clamp(x, half, this.W - half);
      };

      canvas.addEventListener('touchstart', (e) => {
        e.preventDefault();
        Synth.unlock();
        if (this.state !== 'playing') return;
        const t = e.changedTouches[0];
        if (t) moveTo(t.clientX);
      }, { passive: false });

      canvas.addEventListener('touchmove', (e) => {
        e.preventDefault();
        if (this.state !== 'playing') return;
        const t = e.changedTouches[0];
        if (t) moveTo(t.clientX);
      }, { passive: false });

      canvas.addEventListener('touchend', (e) => {
        e.preventDefault();
      }, { passive: false });

      canvas.addEventListener('touchcancel', (e) => {
        e.preventDefault();
      }, { passive: false });

      canvas.addEventListener('mousedown', () => {
        Synth.unlock();
      });

      canvas.addEventListener('mousemove', (e) => {
        if (this.state !== 'playing') return;
        moveTo(e.clientX);
      });
    },

    /* ---------------- Кнопки ---------------- */
    bindUI: function () {
      const d = this.dom;

      if (d.btnPlay) {
        d.btnPlay.addEventListener('click', (e) => {
          e.preventDefault();
          Synth.unlock();
          this.startGame();
        });
      }

      if (d.btnRetry) {
        d.btnRetry.addEventListener('click', (e) => {
          e.preventDefault();
          Synth.unlock();
          this.startGame();
        });
      }

      if (d.btnPause) {
        d.btnPause.addEventListener('click', (e) => {
          e.preventDefault();
          e.stopPropagation();
          this.togglePause();
        });
      }

      if (d.btnResume) {
        d.btnResume.addEventListener('click', (e) => {
          e.preventDefault();
          this.togglePause();
        });
      }

      document.addEventListener('visibilitychange', () => {
        if (document.hidden && this.state === 'playing') {
          this.togglePause();
        }
      });
    },

    /* ---------------- Рекорд ---------------- */
    loadBest: function () {
      try {
        const raw = window.localStorage.getItem(STORAGE_KEY);
        const v = parseInt(raw, 10);
        return isNaN(v) || v < 0 ? 0 : v;
      } catch (err) {
        return 0;
      }
    },

    saveBest: function (v) {
      try {
        window.localStorage.setItem(STORAGE_KEY, String(v));
      } catch (err) {
        /* ignore */
      }
    },

    /* ---------------- Управление состоянием ---------------- */
    startGame: function () {
      this.score = 0;
      this.combo = 1;
      this.shield = 1;
      this.nextSpeedScore = 100;
      this.shake = 0;
      this.wideTimer = 0;
      this.spawnTimer = 0;
      this.turretTimer = 6;

      this.balls.length = 0;
      this.crystals.length = 0;
      this.bonuses.length = 0;
      this.turrets.length = 0;
      this.particles.length = 0;

      this.paddle.w = this.paddle.baseW;
      this.paddle.x = this.W / 2;
      this.paddle.targetX = this.W / 2;
      this.paddle.vx = 0;
      this.paddle.tilt = 0;

      for (let i = 0; i < 3; i++) {
        this.spawnCrystal(true);
      }
      this.spawnBall();

      if (this.dom.overlayStart) this.dom.overlayStart.classList.add('hidden');
      if (this.dom.overlayOver) this.dom.overlayOver.classList.add('hidden');
      if (this.dom.overlayPause) this.dom.overlayPause.classList.add('hidden');
      if (this.dom.btnPause) this.dom.btnPause.textContent = '⏸';

      this.state = 'playing';
      this.updateHUD();
    },

    togglePause: function () {
      if (this.state === 'playing') {
        this.state = 'paused';
        if (this.dom.overlayPause) this.dom.overlayPause.classList.remove('hidden');
        if (this.dom.btnPause) this.dom.btnPause.textContent = '▶';
      } else if (this.state === 'paused') {
        this.state = 'playing';
        this.lastTime = 0;
        if (this.dom.overlayPause) this.dom.overlayPause.classList.add('hidden');
        if (this.dom.btnPause) this.dom.btnPause.textContent = '⏸';
      }
    },

    gameOver: function () {
      this.state = 'over';
      Synth.lose();
      this.shakeIt(16);

      if (this.score > this.best) {
        this.best = this.score;
        this.saveBest(this.best);
      }

      if (this.dom.finalScore) this.dom.finalScore.textContent = String(this.score);
      if (this.dom.bestScore) this.dom.bestScore.textContent = String(this.best);
      if (this.dom.startBest) this.dom.startBest.textContent = String(this.best);
      if (this.dom.btnPause) this.dom.btnPause.textContent = '⏸';
      if (this.dom.overlayOver) this.dom.overlayOver.classList.remove('hidden');

      setTimeout(() => Synth.over(), 260);
    },

    /* ---------------- HUD ---------------- */
    updateHUD: function () {
      const d = this.dom;
      if (d.score) d.score.textContent = String(this.score);
      if (d.combo) {
        d.combo.textContent = 'x' + this.combo;
        d.combo.style.color = this.combo >= 6 ? '#ff5cd8' : (this.combo >= 3 ? '#ffd24a' : '#38e8ff');
      }
      if (d.shieldFill) {
        d.shieldFill.style.width = Math.round((this.shield / this.shieldMax) * 100) + '%';
      }
    },

    /* ---------------- Цикл ---------------- */
    frame: function (t) {
      const now = t / 1000;
      let dt = this.lastTime ? now - this.lastTime : 0.016;
      this.lastTime = now;
      if (!(dt > 0)) dt = 0.016;
      if (dt > 0.05) dt = 0.05;

      this.update(dt);
      this.render();

      this.rafId = requestAnimationFrame(this.frameBound);
    },

    update: function (dt) {
      if (this.shake > 0) {
        this.shake = Math.max(0, this.shake - dt * 34);
      }

      // частицы живут всегда
      for (let i = this.particles.length - 1; i >= 0; i--) {
        const p = this.particles[i];
        p.update(dt);
        if (p.dead) this.particles.splice(i, 1);
      }

      if (this.state !== 'playing') return;

      this.updatePaddle(dt);

      if (this.wideTimer > 0) {
        this.wideTimer -= dt;
        if (this.wideTimer < 0) this.wideTimer = 0;
      }

      this.updateBalls(dt);
      this.updateCrystals(dt);
      this.updateBonuses(dt);
      this.updateTurrets(dt);
      this.maybeSpawnTurret(dt);
    },

    /* ---------------- Платформа ---------------- */
    updatePaddle: function (dt) {
      const p = this.paddle;
      const targetW = this.wideTimer > 0 ? p.baseW * 1.4 : p.baseW;
      p.w += (targetW - p.w) * Math.min(1, dt * 9);

      const half = p.w / 2;
      const tx = clamp(p.targetX, half, this.W - half);
      const prevX = p.x;
      const k = 1 - Math.pow(1e-9, dt);
      p.x = lerp(p.x, tx, k);
      p.x = clamp(p.x, half, this.W - half);
      p.vx = (p.x - prevX) / Math.max(dt, 0.001);

      const targetTilt = clamp(p.vx * 0.00028, -0.30, 0.30);
      p.tilt = lerp(p.tilt, targetTilt, Math.min(1, dt * 12));
    },

    /* ---------------- Шары ---------------- */
    makeBall: function (x, y, vx, vy, speed) {
      const sp = speed || this.ballSpeed;
      const m = Math.hypot(vx, vy) || 1;
      return {
        x: x,
        y: y,
        r: this.ballR,
        speed: sp,
        vx: (vx / m) * sp,
        vy: (vy / m) * sp,
        trail: []
      };
    },

    spawnBall: function () {
      const p = this.paddle;
      const angle = -Math.PI / 2 + rand(-0.4, 0.4);
      const b = this.makeBall(
        p.x,
        p.y - this.ballR - 8,
        Math.cos(angle),
        Math.sin(angle),
        this.ballSpeed
      );
      this.balls.push(b);
    },

    updateBalls: function (dt) {
      for (let i = this.balls.length - 1; i >= 0; i--) {
        const b = this.balls[i];

        b.trail.push({ x: b.x, y: b.y });
        if (b.trail.length > 9) b.trail.shift();

        const m = Math.hypot(b.vx, b.vy) || 1;
        b.vx = (b.vx / m) * b.speed;
        b.vy = (b.vy / m) * b.speed;

        b.x += b.vx * dt;
        b.y += b.vy * dt;

        if (b.x - b.r < 0) {
          b.x = b.r;
          b.vx = Math.abs(b.vx);
          Synth.bounce();
        } else if (b.x + b.r > this.W) {
          b.x = this.W - b.r;
          b.vx = -Math.abs(b.vx);
          Synth.bounce();
        }

        if (b.y - b.r < this.topBound) {
          b.y = this.topBound + b.r;
          b.vy = Math.abs(b.vy);
          Synth.bounce();
        }

        this.collidePaddle(b);
        this.collideCrystals(b);
        this.collideTurrets(b);

        if (b.y - b.r > this.H) {
          this.balls.splice(i, 1);
          this.onBallLost();
        }
      }
    },

    onBallLost: function () {
      if (this.balls.length > 0) return;

      this.combo = 1;

      if (this.shield > 0) {
        this.shield -= 1;
        Synth.shieldHit();
        this.shakeIt(6);
        this.updateHUD();
        this.spawnBall();
      } else {
        this.updateHUD();
        this.gameOver();
      }
    },

    collidePaddle: function (b) {
      const p = this.paddle;
      if (b.vy <= 0) return;

      const top = p.y;
      const half = p.w / 2;

      if (b.y + b.r < top) return;
      if (b.y - b.r > top + p.h + 4) return;
      if (b.x + b.r < p.x - half || b.x - b.r > p.x + half) return;

      const rel = clamp((b.x - p.x) / half, -1, 1);
      const angle = rel * 1.05;

      b.speed = Math.min(b.speed * 1.012, this.ballSpeed * 2.3);

      let vx = Math.sin(angle) * b.speed + p.vx * 0.10;
      let vy = -Math.abs(Math.cos(angle) * b.speed);
      let m = Math.hypot(vx, vy) || 1;
      vx = (vx / m) * b.speed;
      vy = (vy / m) * b.speed;

      if (vy > -b.speed * 0.38) {
        vy = -b.speed * 0.38;
        m = Math.hypot(vx, vy) || 1;
        vx = (vx / m) * b.speed;
        vy = (vy / m) * b.speed;
      }

      b.vx = vx;
      b.vy = vy;
      b.y = top - b.r - 0.5;

      Synth.paddle();
      this.shakeIt(2.2);
      this.burst(b.x, top, 5, '#8ff6ff', -Math.PI * 0.85, -Math.PI * 0.15);
    },

    collideCrystals: function (b) {
      for (let i = this.crystals.length - 1; i >= 0; i--) {
        const c = this.crystals[i];
        if (c.hitTest(b.x, b.y, b.r)) {
          this.destroyCrystal(i);
          break;
        }
      }
    },

    collideTurrets: function (b) {
      for (let i = 0; i < this.turrets.length; i++) {
        const t = this.turrets[i];
        const cx = clamp(b.x, t.x - t.w / 2, t.x + t.w / 2);
        const cy = clamp(b.y, t.y - t.h / 2, t.y + t.h / 2);
        const dx = b.x - cx;
        const dy = b.y - cy;
        const d2 = dx * dx + dy * dy;

        if (d2 > b.r * b.r) continue;

        let nx;
        let ny;

        if (d2 > 0.0001) {
          const d = Math.sqrt(d2);
          nx = dx / d;
          ny = dy / d;
        } else {
          const ox = (t.w / 2 + b.r) - Math.abs(b.x - t.x);
          const oy = (t.h / 2 + b.r) - Math.abs(b.y - t.y);
          if (ox < oy) {
            nx = (b.x >= t.x ? 1 : -1);
            ny = 0;
          } else {
            nx = 0;
            ny = (b.y >= t.y ? 1 : -1);
          }
        }

        const dot = b.vx * nx + b.vy * ny;
        b.vx -= 2 * dot * nx;
        b.vy -= 2 * dot * ny;

        b.speed = Math.min(b.speed * 1.15, this.ballSpeed * 2.6);
        const m = Math.hypot(b.vx, b.vy) || 1;
        b.vx = (b.vx / m) * b.speed;
        b.vy = (b.vy / m) * b.speed;

        b.x = cx + nx * (b.r + 1);
        b.y = cy + ny * (b.r + 1);

        Synth.turret();
        this.shakeIt(7);
        this.burst(b.x, b.y, 8, '#ff3b5c', -Math.PI, 0);
        break;
      }
    },

    /* ---------------- Кристаллы ---------------- */
    spawnCrystal: function (force) {
      if (!force && this.crystals.length >= 5) return;
      if (this.crystals.length >= 5) return;

      const size = clamp(this.W * 0.115, 32, 62);
      const margin = size * 0.75;
      const colors = ['#38e8ff', '#b25cff', '#ff5cd8', '#5cffb0'];

      let x = this.W / 2;
      let y = Math.max(this.topBound + size, this.H * 0.28);

      for (let attempt = 0; attempt < 14; attempt++) {
        const cx = rand(margin, Math.max(margin + 1, this.W - margin));
        const cy = rand(this.topBound + size * 0.7, Math.max(this.topBound + size, this.H * 0.46));

        let ok = true;
        for (let i = 0; i < this.crystals.length; i++) {
          const o = this.crystals[i];
          if (Math.hypot(o.x - cx, o.y - cy) < size * 1.15) {
            ok = false;
            break;
          }
        }
        if (ok) {
          x = cx;
          y = cy;
          break;
        }
      }

      this.crystals.push(new E.Crystal(x, y, size, size, colors[randInt(0, colors.length - 1)]));
    },

    updateCrystals: function (dt) {
      for (let i = 0; i < this.crystals.length; i++) {
        this.crystals[i].update(dt);
      }

      if (this.spawnTimer > 0) this.spawnTimer -= dt;

      const limit = Math.min(5, 3 + Math.floor(this.score / 300));
      if (this.crystals.length < limit && this.spawnTimer <= 0) {
        this.spawnCrystal();
        this.spawnTimer = rand(0.8, 1.6);
      }
    },

    destroyCrystal: function (index) {
      const c = this.crystals[index];
      if (!c) return;
      this.crystals.splice(index, 1);

      this.score += 10 * this.combo;

      const count = randInt(12, 15);
      this.burst(c.x, c.y, count, c.color, -Math.PI * 0.98, -Math.PI * 0.02);

      this.combo = Math.min(this.combo + 1, 20);
      Synth.crystal(this.combo);
      this.shakeIt(3 + Math.min(this.combo, 9));

      if (Math.random() < 0.25) {
        this.dropBonus(c.x, c.y);
      }

      while (this.score >= this.nextSpeedScore) {
        this.nextSpeedScore += 100;
        const maxSpeed = this.ballSpeed * 2.4;
        for (let i = 0; i < this.balls.length; i++) {
          this.balls[i].speed = Math.min(this.balls[i].speed * 1.07, maxSpeed);
        }
        this.shakeIt(5);
      }

      this.updateHUD();
      this.spawnCrystal();
    },

    /* ---------------- Бонусы ---------------- */
    dropBonus: function (x, y) {
      const r = Math.random();
      const type = r < 0.36 ? 'multi' : (r < 0.70 ? 'wide' : 'shield');
      this.bonuses.push(new E.Bonus(x, y, type));
    },

    updateBonuses: function (dt) {
      const p = this.paddle;

      for (let i = this.bonuses.length - 1; i >= 0; i--) {
        const bo = this.bonuses[i];
        bo.update(dt, this.W, this.H);

        const hit = bo.y + bo.r >= p.y &&
                    bo.y - bo.r <= p.y + p.h + 6 &&
                    bo.x + bo.r >= p.x - p.w / 2 &&
                    bo.x - bo.r <= p.x + p.w / 2;

        if (hit) {
          this.burst(bo.x, bo.y, 14, bo.color, -Math.PI, 0);
          this.applyBonus(bo.type);
          this.bonuses.splice(i, 1);
          continue;
        }

        if (bo.dead) this.bonuses.splice(i, 1);
      }
    },

    applyBonus: function (type) {
      Synth.bonus();
      this.shakeIt(4);

      if (type === 'multi') {
        const clones = [];
        for (let i = 0; i < this.balls.length; i++) {
          const b = this.balls[i];
          const ang = Math.atan2(b.vy, b.vx);
          const off = (Math.random() < 0.5 ? 1 : -1) * rand(0.35, 0.6);
          clones.push(this.makeBall(
            b.x,
            b.y,
            Math.cos(ang + off),
            Math.sin(ang + off),
            b.speed
          ));
        }
        for (let i = 0; i < clones.length; i++) {
          if (this.balls.length >= 6) break;
          this.balls.push(clones[i]);
        }
      } else if (type === 'wide') {
        this.wideTimer = WIDE_DURATION;
      } else if (type === 'shield') {
        this.shield = Math.min(this.shieldMax, this.shield + 1);
        this.updateHUD();
      }
    },

    /* ---------------- Турели ---------------- */
    updateTurrets: function (dt) {
      for (let i = 0; i < this.turrets.length; i++) {
        this.turrets[i].update(dt, this.W, this.H);
      }
    },

    maybeSpawnTurret: function (dt) {
      if (this.score < 150) return;

      this.turretTimer -= dt;
      if (this.turretTimer > 0) return;

      const maxTurrets = Math.min(4, 1 + Math.floor((this.score - 150) / 400));
      if (this.turrets.length >= maxTurrets) {
        this.turretTimer = 2;
        return;
      }

      this.turretTimer = rand(4.5, 7.5);

      const w = clamp(this.W * 0.17, 46, 96);
      const h = clamp(this.H * 0.028, 18, 30);
      const x = rand(w, Math.max(w + 1, this.W - w));
      const y = rand(this.H * 0.20, Math.max(this.H * 0.21, this.H * 0.50));

      this.turrets.push(new E.Turret(x, y, w, h));
      this.burst(x, y, 8, '#ff3b5c', -Math.PI, 0);
    },

    /* ---------------- Эффекты ---------------- */
    shakeIt: function (mag) {
      if (mag > this.shake) this.shake = mag;
    },

    burst: function (x, y, count, color, angleFrom, angleTo) {
      const from = angleFrom === undefined ? -Math.PI : angleFrom;
      const to = angleTo === undefined ? 0 : angleTo;

      for (let i = 0; i < count; i++) {
        const t = count > 1 ? i / (count - 1) : 0.5;
        const a = from + (to - from) * t + rand(-0.12, 0.12);
        this.particles.push(new E.Particle(x, y, {
          angle: a,
          speed: rand(70, 300),
          life: rand(0.35, 0.85),
          size: rand(1.6, 4.2),
          color: color,
          gravity: rand(120, 340)
        }));
      }

      if (this.particles.length > 420) {
        this.particles.splice(0, this.particles.length - 420);
      }
    },

    /* ---------------- Отрисовка ---------------- */
    render: function () {
      const ctx = this.ctx;
      const W = this.W;
      const H = this.H;

      ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
      ctx.globalAlpha = 1;
      ctx.shadowBlur = 0;

      ctx.fillStyle = '#05060b';
      ctx.fillRect(0, 0, W, H);

      if (this.bgGrad) {
        ctx.fillStyle = this.bgGrad;
        ctx.fillRect(0, 0, W, H);
      }

      this.drawGrid(ctx);

      let ox = 0;
      let oy = 0;
      if (this.shake > 0.2) {
        ox = rand(-this.shake, this.shake);
        oy = rand(-this.shake, this.shake);
      }

      ctx.save();
      ctx.translate(ox, oy);

      this.drawCrystals(ctx);
      this.drawTurrets(ctx);
      this.drawBonuses(ctx);

      if (this.state !== 'menu') {
        this.drawPaddle(ctx);
        this.drawBalls(ctx);
      }

      this.drawParticles(ctx);

      ctx.restore();
    },

    drawGrid: function (ctx) {
      const step = Math.max(38, Math.round(this.W / 9));

      ctx.save();
      ctx.strokeStyle = 'rgba(56, 232, 255, 0.055)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      for (let x = 0; x <= this.W + step; x += step) {
        ctx.moveTo(Math.round(x) + 0.5, 0);
        ctx.lineTo(Math.round(x) + 0.5, this.H);
      }
      for (let y = 0; y <= this.H + step; y += step) {
        ctx.moveTo(0, Math.round(y) + 0.5);
        ctx.lineTo(this.W, Math.round(y) + 0.5);
      }
      ctx.stroke();

      ctx.strokeStyle = 'rgba(255, 59, 92, 0.30)';
      ctx.shadowBlur = 12;
      ctx.shadowColor = 'rgba(255, 59, 92, 0.7)';
      ctx.beginPath();
      ctx.moveTo(0, this.H - 1.5);
      ctx.lineTo(this.W, this.H - 1.5);
      ctx.stroke();
      ctx.restore();
    },

    drawCrystals: function (ctx) {
      for (let i = 0; i < this.crystals.length; i++) {
        this.crystals[i].draw(ctx);
        ctx.shadowBlur = 0;
        ctx.globalAlpha = 1;
      }
    },

    drawTurrets: function (ctx) {
      for (let i = 0; i < this.turrets.length; i++) {
        this.turrets[i].draw(ctx);
        ctx.shadowBlur = 0;
        ctx.globalAlpha = 1;
      }
    },

    drawBonuses: function (ctx) {
      for (let i = 0; i < this.bonuses.length; i++) {
        this.bonuses[i].draw(ctx);
        ctx.shadowBlur = 0;
        ctx.globalAlpha = 1;
      }
    },

    drawParticles: function (ctx) {
      for (let i = 0; i < this.particles.length; i++) {
        this.particles[i].draw(ctx);
      }
      ctx.globalAlpha = 1;
      ctx.shadowBlur = 0;
    },

    drawBalls: function (ctx) {
      for (let i = 0; i < this.balls.length; i++) {
        const b = this.balls[i];

        for (let j = 0; j < b.trail.length; j++) {
          const t = b.trail[j];
          const a = (j + 1) / b.trail.length;
          ctx.globalAlpha = a * 0.32;
          ctx.fillStyle = '#38e8ff';
          ctx.beginPath();
          ctx.arc(t.x, t.y, b.r * a * 0.9, 0, U.TAU);
          ctx.fill();
        }
        ctx.globalAlpha = 1;

        ctx.save();
        ctx.shadowBlur = 20;
        ctx.shadowColor = '#8ff6ff';

        const g = ctx.createRadialGradient(
          b.x - b.r * 0.3,
          b.y - b.r * 0.3,
          b.r * 0.2,
          b.x,
          b.y,
          b.r
        );
        g.addColorStop(0, '#ffffff');
        g.addColorStop(0.5, '#8ff6ff');
        g.addColorStop(1, '#1aa9ff');

        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(b.x, b.y, b.r, 0, U.TAU);
        ctx.fill();
        ctx.restore();
      }

      ctx.globalAlpha = 1;
      ctx.shadowBlur = 0;
    },

    drawPaddle: function (ctx) {
      const p = this.paddle;
      const wide = this.wideTimer > 0;

      ctx.save();
      ctx.translate(p.x, p.y + p.h / 2);
      ctx.rotate(p.tilt);

      ctx.shadowBlur = 22;
      ctx.shadowColor = wide ? '#7dff6b' : '#38e8ff';

      const grad = ctx.createLinearGradient(-p.w / 2, 0, p.w / 2, 0);
      grad.addColorStop(0, '#12395a');
      grad.addColorStop(0.5, wide ? '#7dff6b' : '#38e8ff');
      grad.addColorStop(1, '#12395a');

      ctx.fillStyle = grad;
      U.roundRect(ctx, -p.w / 2, -p.h / 2, p.w, p.h, p.h / 2);
      ctx.fill();

      ctx.shadowBlur = 0;
      ctx.fillStyle = 'rgba(255, 255, 255, 0.75)';
      U.roundRect(ctx, -p.w / 2 + 3, -p.h / 2 + 2, p.w - 6, p.h * 0.32, p.h * 0.16);
      ctx.fill();

      ctx.restore();

      if (wide) {
        const tw = p.w * (this.wideTimer / WIDE_DURATION);
        ctx.save();
        ctx.shadowBlur = 10;
        ctx.shadowColor = '#7dff6b';
        ctx.fillStyle = 'rgba(125, 255, 107, 0.85)';
        ctx.fillRect(p.x - tw / 2, p.y + p.h + 7, tw, 3);
        ctx.restore();
      }

      ctx.globalAlpha = 1;
      ctx.shadowBlur = 0;
    }
  };

  /* ---------------- Экспорт и автозапуск ---------------- */
  NG.Engine = Engine;
  NG.modules = NG.modules || {};
  NG.modules.engine = VERSION;

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', function () {
      Engine.init();
    });
  } else {
    Engine.init();
  }
})();