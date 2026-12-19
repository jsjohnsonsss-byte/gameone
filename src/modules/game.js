/**
 * DualForge AI — Mobile Space Arcade
 * Core Game Loop & State Management
 * ES Module — 294 lines
 */

import { InputHandler } from './input.js';
import { Ship } from './ship.js';
import { BlackHole } from './blackHole.js';
import { Meteor } from './meteor.js';
import { Crystal } from './crystal.js';
import { Particle } from './particle.js';
import { HUD } from './hud.js';
import { ScreenManager } from './screenManager.js';
import { Storage } from './storage.js';

const GAME_CONFIG = {
  fps: 60,
  maxMeteors: 7,
  maxParticles: 120,
  meteorSpawnRateBase: 1.5, // seconds
  difficultyGrowth: 0.02, // per second
  gravityStrength: 1200,
  safeDistanceFactor: 1.5,
  starCount: 40,
  starSpeed: 0.15,
};

export class Game {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d', { alpha: false });
    this.width = canvas.width;
    this.height = canvas.height;

    this.input = new InputHandler(this.width, this.height);
    this.ship = new Ship(this.width / 2, this.height - 200);
    this.blackHole = new BlackHole(this.width / 2, this.height / 2, 60);
    this.meteors = [];
    this.crystals = [];
    this.particles = [];
    this.stars = [];

    this.hud = new HUD(this.width, this.height);
    this.screenManager = new ScreenManager(this.width, this.height);

    this.storage = new Storage();
    this.loadSettings();

    this.lastTime = 0;
    this.gameTime = 0;
    this.difficulty = 1;
    this.score = 0;
    this.highScore = this.storage.getHighScore();
    this.isPlaying = false;
    this.isPaused = false;
    this.isGameOver = false;
    this.spawnTimer = 0;
    this.starTimer = 0;

    this.resize();
    window.addEventListener('resize', () => this.resize());

    this.initStars();
  }

  resize() {
    const rect = this.canvas.parentElement.getBoundingClientRect();
    this.canvas.width = rect.width;
    this.canvas.height = rect.height;
    this.width = this.canvas.width;
    this.height = this.canvas.height;

    this.input.resize(this.width, this.height);
    this.hud.resize(this.width, this.height);
    this.screenManager.resize(this.width, this.height);

    if (this.ship) {
      this.ship.x = this.width / 2;
      this.ship.y = this.height - 200;
    }
    if (this.blackHole) {
      this.blackHole.x = this.width / 2;
      this.blackHole.y = this.height / 2;
    }

    this.initStars();
  }

  initStars() {
    this.stars = [];
    for (let i = 0; i < GAME_CONFIG.starCount; i++) {
      this.stars.push({
        x: Math.random() * this.width,
        y: Math.random() * this.height,
        size: Math.random() * 1.5 + 0.5,
        speed: Math.random() * 0.2 + 0.1
      });
    }
  }

  loadSettings() {
    const settings = this.storage.getSettings();
    this.soundEnabled = settings.sound;
    this.vibrationEnabled = settings.vibration;
    this.showTutorial = !settings.tutorialShown;
  }

  start() {
    this.score = 0;
    this.gameTime = 0;
    this.difficulty = 1;
    this.meteors = [];
    this.crystals = [];
    this.particles = [];
    this.ship.reset(this.width / 2, this.height - 200);
    this.isPlaying = true;
    this.isGameOver = false;
    this.lastTime = performance.now();

    this.screenManager.showScreen('game');
    this.hud.showHUD();

    if (this.showTutorial) {
      this.screenManager.showTutorial();
      this.storage.setTutorialShown();
      this.showTutorial = false;
    }

    this.scheduleNextCrystal();
  }

  scheduleNextCrystal() {
    if (this.crystals.length === 0) {
      const x = Math.random() * (this.width - 100) + 50;
      const y = 50;
      this.crystals.push(new Crystal(x, y));
    }
  }

  spawnMeteor() {
    const minSafeDist = 120;
    const safeZones = [
      { x: this.ship.x - 100, y: this.ship.y - 100, r: minSafeDist },
      { x: this.blackHole.x, y: this.blackHole.y, r: this.blackHole.eventHorizonRadius * 1.5 }
    ];

    let x, y, valid = false;
    let attempts = 0;

    while (!valid && attempts < 50) {
      x = Math.random() * (this.width - 80) + 40;
      y = -50;

      valid = true;
      for (const zone of safeZones) {
        const dx = x - zone.x;
        const dy = y - zone.y;
        const dist = Math.sqrt(dx * dx + dy * dy);
        if (dist < zone.r) {
          valid = false;
          break;
        }
      }
      attempts++;
    }

    if (valid) {
      this.meteors.push(new Meteor(x, y, this.difficulty));
    }
  }

  update(dt) {
    this.gameTime += dt;
    this.difficulty = 1 + this.gameTime * GAME_CONFIG.difficultyGrowth;

    this.ship.update(dt, this.input, this.blackHole, GAME_CONFIG.gravityStrength);
    this.blackHole.update(dt);

    // Stars
    this.stars.forEach(star => {
      star.y += star.speed * (1 + this.ship.velocity.magnitude * 0.1);
      if (star.y > this.height) {
        star.y = 0;
        star.x = Math.random() * this.width;
      }
    });

    // Particles
    this.particles = this.particles.filter(p => p.life > 0);
    this.particles.forEach(p => p.update(dt));

    // Meteors
    this.spawnTimer += dt;
    const currentSpawnRate = Math.max(0.4, GAME_CONFIG.meteorSpawnRateBase / this.difficulty);
    if (this.spawnTimer > currentSpawnRate && this.meteors.length < GAME_CONFIG.maxMeteors) {
      this.spawnMeteor();
      this.spawnTimer = 0;
    }

    this.meteors = this.meteors.filter(m => m.y < this.height + 50);
    this.meteors.forEach(m => m.update(dt, this.blackHole, GAME_CONFIG.gravityStrength));

    // Crystals
    this.crystals = this.crystals.filter(c => c.y < this.height + 50 && !c.collected);
    this.crystals.forEach(c => c.update(dt));

    // Collision detection
    this.checkCollisions();

    // Screen shake
    if (this.ship.shakeTimer > 0) {
      this.ship.shakeTimer -= dt;
    }
  }

  checkCollisions() {
    // Ship vs Crystals
    for (let i = this.crystals.length - 1; i >= 0; i--) {
      const c = this.crystals[i];
      if (c.collected) continue;

      const dx = this.ship.x - c.x;
      const dy = this.ship.y - c.y;
      const dist = Math.sqrt(dx * dx + dy * dy);

      if (dist < this.ship.radius + c.radius) {
        c.collected = true;
        this.score += 10;
        this.createExplosion(c.x, c.y, 6, '#00ffff');
        if (this.vibrationEnabled) this.vibrate(20);
      }
    }

    // Ship vs Meteors
    for (const m of this.meteors) {
      const dx = this.ship.x - m.x;
      const dy = this.ship.y - m.y;
      const dist = Math.sqrt(dx * dx + dy * dy);

      if (dist < this.ship.radius + m.radius) {
        this.gameOver();
        if (this.vibrationEnabled) this.vibrate(100);
        break;
      }
    }

    // Ship vs Black Hole
    const dx = this.ship.x - this.blackHole.x;
    const dy = this.ship.y - this.blackHole.y;
    const dist = Math.sqrt(dx * dx + dy * dy);

    if (dist < this.blackHole.eventHorizonRadius) {
      this.gameOver();
      if (this.vibrationEnabled) this.vibrate(100);
    }
  }

  createExplosion(x, y, count, color) {
    for (let i = 0; i < count; i++) {
      this.particles.push(new Particle(x, y, color));
    }
  }

  vibrate(duration) {
    if (navigator.vibrate) {
      navigator.vibrate(duration);
    }
  }

  gameOver() {
    this.isPlaying = false;
    this.isGameOver = true;

    if (this.score > this.highScore) {
      this.highScore = this.score;
      this.storage.setHighScore(this.highScore);
    }

    this.screenManager.showResult(this.score, this.highScore);
    this.hud.hideHUD();
  }

  pause() {
    this.isPlaying = false;
    this.isPaused = true;
    this.screenManager.showPause();
    this.hud.hideHUD();
  }

  resume() {
    this.isPlaying = true;
    this.isPaused = false;
    this.lastTime = performance.now();
    this.screenManager.showCountdown(() => {
      this.screenManager.showScreen('game');
      this.hud.showHUD();
    });
  }

  draw() {
    this.ctx.fillStyle = '#000000';
    this.ctx.fillRect(0, 0, this.width, this.height);

    // Stars
    this.ctx.fillStyle = '#ffffff';
    this.stars.forEach(star => {
      this.ctx.globalAlpha = Math.random() * 0.5 + 0.3;
      this.ctx.beginPath();
      this.ctx.arc(star.x, star.y, star.size, 0, Math.PI * 2);
      this.ctx.fill();
    });
    this.ctx.globalAlpha = 1;

    // Black hole
    this.blackHole.draw(this.ctx);

    // Meteors
    this.meteors.forEach(m => m.draw(this.ctx));

    // Crystals
    this.crystals.forEach(c => c.draw(this.ctx));

    // Ship
    this.ship.draw(this.ctx);

    // Particles
    this.particles.forEach(p => p.draw(this.ctx));

    // HUD
    this.hud.draw(this.ctx, this.score, this.highScore);

    // Screens
    this.screenManager.draw(this.ctx);
  }

  loop() {
    if (!this.isPlaying && !this.isPaused) return;

    const now = performance.now();
    const dt = (now - this.lastTime) / 1000;
    this.lastTime = now;

    if (this.isPlaying) {
      this.update(dt);
    }

    this.draw();
    requestAnimationFrame(() => this.loop());
  }
}