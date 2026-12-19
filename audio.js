window.NeonGame = window.NeonGame || {};

window.NeonGame.Synth = (function () {
  'use strict';

  function clamp(v, a, b) {
    return v < a ? a : (v > b ? b : v);
  }

  const synth = {
    ctx: null,
    master: null,
    ok: false,
    enabled: true,
    volume: 0.22,
    name: 'NeonSynth',

    init: function () {
      if (this.ctx) return this.ok;
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) {
        this.ok = false;
        return false;
      }
      try {
        this.ctx = new AC();
        this.master = this.ctx.createGain();
        this.master.gain.value = this.volume;
        this.master.connect(this.ctx.destination);
        this.ok = true;
      } catch (err) {
        this.ctx = null;
        this.master = null;
        this.ok = false;
      }
      return this.ok;
    },

    unlock: function () {
      this.init();
      if (this.ctx && this.ctx.state === 'suspended') {
        try {
          this.ctx.resume();
        } catch (err) {
          /* ignore */
        }
      }
      return this.ok;
    },

    suspend: function () {
      if (this.ctx && this.ctx.state === 'running') {
        try {
          this.ctx.suspend();
        } catch (err) {
          /* ignore */
        }
      }
    },

    setVolume: function (v) {
      this.volume = clamp(v, 0, 1);
      if (this.master) this.master.gain.value = this.volume;
      return this.volume;
    },

    setEnabled: function (flag) {
      this.enabled = !!flag;
      return this.enabled;
    },

    tone: function (o) {
      if (!this.ok || !this.ctx || !this.enabled) return;

      const now = this.ctx.currentTime + (o.delay || 0);
      const dur = o.dur || 0.12;

      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();

      osc.type = o.type || 'sine';
      osc.frequency.setValueAtTime(Math.max(20, o.freq || 440), now);
      if (o.freq2) {
        osc.frequency.exponentialRampToValueAtTime(Math.max(20, o.freq2), now + dur);
      }

      const vol = o.vol === undefined ? 0.3 : o.vol;
      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.exponentialRampToValueAtTime(Math.max(0.0002, vol), now + 0.01);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + dur);

      osc.connect(gain);
      gain.connect(this.master);
      osc.start(now);
      osc.stop(now + dur + 0.03);

      osc.onended = function () {
        try {
          osc.disconnect();
          gain.disconnect();
        } catch (err) {
          /* ignore */
        }
      };
    },

    bounce: function () {
      this.tone({ freq: 380, freq2: 240, dur: 0.07, type: 'triangle', vol: 0.16 });
    },

    paddle: function () {
      this.tone({ freq: 520, freq2: 330, dur: 0.08, type: 'square', vol: 0.11 });
    },

    crystal: function (combo) {
      const base = 480 * Math.pow(1.05, Math.min(combo, 16));
      this.tone({ freq: base, dur: 0.09, type: 'sine', vol: 0.22 });
      this.tone({ freq: base * 1.5, dur: 0.11, type: 'sine', vol: 0.13, delay: 0.05 });
    },

    bonus: function () {
      const notes = [660, 880, 1180];
      for (let i = 0; i < notes.length; i++) {
        this.tone({ freq: notes[i], dur: 0.1, type: 'triangle', vol: 0.18, delay: i * 0.06 });
      }
    },

    turret: function () {
      this.tone({ freq: 170, freq2: 70, dur: 0.16, type: 'sawtooth', vol: 0.15 });
    },

    shieldHit: function () {
      this.tone({ freq: 300, freq2: 640, dur: 0.22, type: 'sine', vol: 0.2 });
    },

    lose: function () {
      this.tone({ freq: 300, freq2: 80, dur: 0.45, type: 'sawtooth', vol: 0.2 });
    },

    over: function () {
      const notes = [440, 350, 262, 180];
      for (let i = 0; i < notes.length; i++) {
        this.tone({
          freq: notes[i],
          freq2: notes[i] * 0.85,
          dur: 0.28,
          type: 'triangle',
          vol: 0.18,
          delay: i * 0.13
        });
      }
    }
  };

  return synth;
})();

/* Маркер готовности модуля — используется в game.js для проверки порядка загрузки */
window.NeonGame.modules = window.NeonGame.modules || {};
window.NeonGame.modules.audio = '1.0';