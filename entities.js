window.NeonGame = window.NeonGame || {};

window.NeonGame.Entities = (function () {
  'use strict';

  const TAU = Math.PI * 2;

  const Utils = {
    TAU: TAU,
    clamp: function (v, a, b) {
      return v < a ? a : (v > b ? b : v);
    },
    lerp: function (a, b, t) {
      return a + (b - a) * t;
    },
    rand: function (a, b) {
      return a + Math.random() * (b - a);
    },
    randInt: function (a, b) {
      return Math.floor(a + Math.random() * (b - a + 1));
    },
    pick: function (arr) {
      return arr[Math.floor(Math.random() * arr.length)];
    },
    dist: function (x1, y1, x2, y2) {
      return Math.hypot(x2 - x1, y2 - y1);
    },
    roundRect: function (ctx, x, y, w, h, r) {
      const rad = Math.min(r, w / 2, h / 2);
      ctx.beginPath();
      ctx.moveTo(x + rad, y);
      ctx.lineTo(x + w - rad, y);
      ctx.arcTo(x + w, y, x + w, y + rad, rad);
      ctx.lineTo(x + w, y + h - rad);
      ctx.arcTo(x + w, y + h, x + w - rad, y + h, rad);
      ctx.lineTo(x + rad, y + h);
      ctx.arcTo(x, y + h, x, y + h - rad, rad);
      ctx.lineTo(x, y + rad);
      ctx.arcTo(x, y, x + rad, y, rad);
      ctx.closePath();
    }
  };

  const clamp = Utils.clamp;
  const rand = Utils.rand;

  /* ---------------------------------------------------------------
   *  Частица (неоновая искра)
   * --------------------------------------------------------------- */
  class Particle {
    constructor(x, y, opts) {
      const o = opts || {};
      const angle = o.angle === undefined ? rand(0, TAU) : o.angle;
      const speed = o.speed === undefined ? rand(70, 280) : o.speed;

      this.x = x;
      this.y = y;
      this.vx = Math.cos(angle) * speed;
      this.vy = Math.sin(angle) * speed;
      this.gravity = o.gravity === undefined ? 220 : o.gravity;
      this.drag = o.drag === undefined ? 0.965 : o.drag;
      this.size = o.size === undefined ? rand(1.6, 4) : o.size;
      this.color = o.color || '#38e8ff';
      this.maxLife = o.life === undefined ? rand(0.4, 0.85) : o.life;
      this.life = this.maxLife;
      this.dead = false;
    }

    update(dt) {
      this.life -= dt;
      if (this.life <= 0) {
        this.dead = true;
        return;
      }
      const d = Math.pow(this.drag, dt * 60);
      this.vx *= d;
      this.vy *= d;
      this.vy += this.gravity * dt;
      this.x += this.vx * dt;
      this.y += this.vy * dt;
    }

    draw(ctx) {
      const t = clamp(this.life / this.maxLife, 0, 1);
      const r = this.size * (0.35 + 0.65 * t);

      ctx.globalAlpha = t;
      ctx.fillStyle = this.color;
      ctx.shadowBlur = 14;
      ctx.shadowColor = this.color;
      ctx.beginPath();
      ctx.arc(this.x, this.y, r, 0, TAU);
      ctx.fill();
      ctx.shadowBlur = 0;
      ctx.globalAlpha = 1;
    }
  }

  /* ---------------------------------------------------------------
   *  Кристалл-мишень
   * --------------------------------------------------------------- */
  class Crystal {
    constructor(x, y, w, h, color) {
      this.x = x;
      this.y = y;
      this.w = w;
      this.h = h;
      this.color = color || '#38e8ff';
      this.phase = rand(0, TAU);
      this.pulse = 1;
      this.t = 0;
      this.spawnT = 0;
      this.dead = false;
    }

    update(dt) {
      this.t += dt;
      this.phase += dt * 2.4;
      this.pulse = 1 + Math.sin(this.phase) * 0.1;
      if (this.spawnT < 1) {
        this.spawnT = Math.min(1, this.spawnT + dt * 3.2);
      }
    }

    draw(ctx) {
      const s = (0.4 + 0.6 * this.spawnT) * this.pulse;
      const w = this.w * s;
      const h = this.h * s;

      ctx.save();
      ctx.translate(this.x, this.y);
      ctx.rotate(Math.sin(this.phase * 0.5) * 0.12);

      ctx.shadowBlur = 26;
      ctx.shadowColor = this.color;

      // внешнее свечение
      ctx.globalAlpha = 0.28;
      ctx.fillStyle = this.color;
      ctx.beginPath();
      ctx.moveTo(0, -h * 0.64);
      ctx.lineTo(w * 0.64, 0);
      ctx.lineTo(0, h * 0.64);
      ctx.lineTo(-w * 0.64, 0);
      ctx.closePath();
      ctx.fill();

      // грань
      ctx.globalAlpha = 1;
      const g = ctx.createLinearGradient(0, -h / 2, 0, h / 2);
      g.addColorStop(0, '#ffffff');
      g.addColorStop(0.45, this.color);
      g.addColorStop(1, 'rgba(0, 0, 0, 0.35)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.moveTo(0, -h / 2);
      ctx.lineTo(w / 2, 0);
      ctx.lineTo(0, h / 2);
      ctx.lineTo(-w / 2, 0);
      ctx.closePath();
      ctx.fill();

      // контур
      ctx.lineWidth = 2;
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.85)';
      ctx.stroke();

      // блик
      ctx.globalAlpha = 0.55;
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.moveTo(0, -h * 0.34);
      ctx.lineTo(w * 0.18, -h * 0.05);
      ctx.lineTo(0, h * 0.12);
      ctx.lineTo(-w * 0.16, -h * 0.05);
      ctx.closePath();
      ctx.fill();

      ctx.restore();
      ctx.globalAlpha = 1;
      ctx.shadowBlur = 0;
    }

    hitTest(x, y, r) {
      return Math.abs(x - this.x) <= this.w / 2 + r &&
             Math.abs(y - this.y) <= this.h / 2 + r;
    }
  }

  /* ---------------------------------------------------------------
   *  Падающий бонус
   *  type: 'multi' | 'wide' | 'shield'
   * --------------------------------------------------------------- */
  class Bonus {
    constructor(x, y, type) {
      this.x = x;
      this.y = y;
      this.type = type || 'multi';
      this.r = 14;
      this.vx = rand(-42, 42);
      this.vy = rand(62, 98);
      this.phase = rand(0, TAU);
      this.rot = 0;
      this.age = 0;
      this.dead = false;
      this.color = this.type === 'multi'
        ? '#2fe8c8'
        : (this.type === 'wide' ? '#7dff6b' : '#ffd24a');
    }

    update(dt, W, H) {
      this.age += dt;
      this.phase += dt * 3;
      this.rot += dt * 1.6;
      this.x += this.vx * dt;
      this.y += this.vy * dt;
      this.r = 14 * (1 + Math.sin(this.phase) * 0.06);

      if (this.x < this.r) {
        this.x = this.r;
        this.vx = Math.abs(this.vx);
      } else if (this.x > W - this.r) {
        this.x = W - this.r;
        this.vx = -Math.abs(this.vx);
      }

      if (this.y > H + 40) {
        this.dead = true;
      }
    }

    draw(ctx) {
      const c = this.color;

      ctx.save();
      ctx.translate(this.x, this.y);
      ctx.shadowBlur = 20;
      ctx.shadowColor = c;

      if (this.type === 'multi') {
        ctx.rotate(this.rot * 0.4);
        const g = ctx.createRadialGradient(-this.r * 0.3, -this.r * 0.3, this.r * 0.15, 0, 0, this.r);
        g.addColorStop(0, '#ffffff');
        g.addColorStop(0.45, c);
        g.addColorStop(1, 'rgba(0, 0, 0, 0.5)');
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(0, 0, this.r, 0, TAU);
        ctx.fill();

        ctx.lineWidth = 1.5;
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.8)';
        ctx.stroke();

        ctx.globalAlpha = 0.85;
        ctx.fillStyle = '#ffffff';
        for (let i = 0; i < 2; i++) {
          const a = this.rot * 2 + i * Math.PI;
          ctx.beginPath();
          ctx.arc(Math.cos(a) * this.r * 0.55, Math.sin(a) * this.r * 0.55, 2, 0, TAU);
          ctx.fill();
        }
      } else if (this.type === 'wide') {
        ctx.rotate(Math.sin(this.rot) * 0.25);
        ctx.fillStyle = c;
        Utils.roundRect(ctx, -this.r, -this.r * 0.55, this.r * 2, this.r * 1.1, this.r * 0.5);
        ctx.fill();

        ctx.lineWidth = 1.5;
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.85)';
        ctx.stroke();

        ctx.fillStyle = 'rgba(255, 255, 255, 0.65)';
        Utils.roundRect(ctx, -this.r * 0.7, -this.r * 0.26, this.r * 1.4, this.r * 0.2, this.r * 0.1);
        ctx.fill();
      } else {
        ctx.rotate(this.rot);
        ctx.fillStyle = c;
        ctx.beginPath();
        ctx.moveTo(0, -this.r);
        ctx.lineTo(this.r * 0.8, 0);
        ctx.lineTo(0, this.r);
        ctx.lineTo(-this.r * 0.8, 0);
        ctx.closePath();
        ctx.fill();

        ctx.lineWidth = 1.5;
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.9)';
        ctx.stroke();

        ctx.beginPath();
        ctx.moveTo(0, -this.r * 0.45);
        ctx.lineTo(this.r * 0.36, 0);
        ctx.lineTo(0, this.r * 0.45);
        ctx.lineTo(-this.r * 0.36, 0);
        ctx.closePath();
        ctx.fillStyle = 'rgba(255, 255, 255, 0.75)';
        ctx.fill();
      }

      ctx.restore();
      ctx.globalAlpha = 1;
      ctx.shadowBlur = 0;
    }
  }

  /* ---------------------------------------------------------------
   *  Опасная турель / шип
   * --------------------------------------------------------------- */
  class Turret {
    constructor(x, y, w, h) {
      this.x = x;
      this.y = y;
      this.w = w;
      this.h = h;
      this.vx = (Math.random() < 0.5 ? -1 : 1) * rand(35, 72);
      this.vy = rand(-18, 18);
      this.phase = rand(0, TAU);
      this.age = 0;
    }

    update(dt, W, H) {
      this.age += dt;
      this.phase += dt * 3;
      this.x += this.vx * dt;
      this.y += this.vy * dt;

      const minX = 4 + this.w / 2;
      const maxX = W - 4 - this.w / 2;
      if (this.x < minX) {
        this.x = minX;
        this.vx = Math.abs(this.vx);
      } else if (this.x > maxX) {
        this.x = maxX;
        this.vx = -Math.abs(this.vx);
      }

      const top = H * 0.18;
      const bottom = H * 0.56;
      if (this.y < top) {
        this.y = top;
        this.vy = Math.abs(this.vy);
      } else if (this.y > bottom) {
        this.y = bottom;
        this.vy = -Math.abs(this.vy);
      }
    }

    draw(ctx) {
      const pulse = 0.5 + 0.5 * Math.sin(this.phase);

      ctx.save();
      ctx.translate(this.x, this.y);
      ctx.shadowBlur = 22;
      ctx.shadowColor = '#ff3b5c';

      const g = ctx.createLinearGradient(0, -this.h / 2, 0, this.h / 2);
      g.addColorStop(0, '#ff7a90');
      g.addColorStop(0.5, '#ff3b5c');
      g.addColorStop(1, '#7a0f22');
      ctx.fillStyle = g;
      Utils.roundRect(ctx, -this.w / 2, -this.h / 2, this.w, this.h, 6);
      ctx.fill();

      ctx.lineWidth = 1.5;
      ctx.strokeStyle = 'rgba(255, 220, 230, 0.85)';
      ctx.stroke();

      // шипы сверху
      ctx.fillStyle = '#ff3b5c';
      ctx.beginPath();
      for (let i = -2; i <= 2; i++) {
        const sx = (i / 2) * (this.w / 2 - 6);
        ctx.moveTo(sx - 4, -this.h / 2);
        ctx.lineTo(sx, -this.h / 2 - 6 - pulse * 3);
        ctx.lineTo(sx + 4, -this.h / 2);
      }
      ctx.fill();

      // шипы снизу
      ctx.beginPath();
      for (let i = -2; i <= 2; i++) {
        const sx = (i / 2) * (this.w / 2 - 6);
        ctx.moveTo(sx - 4, this.h / 2);
        ctx.lineTo(sx, this.h / 2 + 6 + pulse * 3);
        ctx.lineTo(sx + 4, this.h / 2);
      }
      ctx.fill();

      // "глаз"
      ctx.beginPath();
      ctx.arc(0, 0, Math.max(3, this.h * 0.22), 0, TAU);
      ctx.fillStyle = 'rgba(255, 240, 245, ' + (0.45 + pulse * 0.55).toFixed(3) + ')';
      ctx.fill();

      ctx.restore();
      ctx.globalAlpha = 1;
      ctx.shadowBlur = 0;
    }

    hitTest(x, y, r) {
      return Math.abs(x - this.x) <= this.w / 2 + r &&
             Math.abs(y - this.y) <= this.h / 2 + r;
    }
  }

  return {
    Utils: Utils,
    Particle: Particle,
    Crystal: Crystal,
    Bonus: Bonus,
    Turret: Turret
  };
})();

/* Маркер готовности модуля — используется в game.js для проверки порядка загрузки */
window.NeonGame.modules = window.NeonGame.modules || {};
window.NeonGame.modules.entities = '1.0';