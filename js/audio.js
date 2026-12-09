// audio.js — every sound is synthesised on the fly; there are no audio files.
const Sfx = (() => {
  let ac = null, out = null, noise = null, muted = false;
  try { muted = localStorage.getItem('shambletown.muted') === '1'; } catch (e) { /* storage unavailable */ }

  function init() {
    if (ac) { if (ac.state === 'suspended') ac.resume(); return; }
    try {
      ac = new (window.AudioContext || window.webkitAudioContext)();
      out = ac.createGain();
      out.gain.value = 0.45;
      const comp = ac.createDynamicsCompressor();
      out.connect(comp); comp.connect(ac.destination);
      noise = ac.createBuffer(1, ac.sampleRate, ac.sampleRate);
      const d = noise.getChannelData(0);
      for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    } catch (e) { ac = null; }
  }
  const ready = () => ac && !muted && ac.state === 'running';

  function burst(dur, freq, q, vol, type = 'lowpass', when = 0) {
    const t = ac.currentTime + when, s = ac.createBufferSource(), f = ac.createBiquadFilter(), g = ac.createGain();
    s.buffer = noise; s.playbackRate.value = 0.8 + Math.random() * 0.4;
    f.type = type; f.frequency.value = freq; f.Q.value = q;
    g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    s.connect(f); f.connect(g); g.connect(out);
    s.start(t, Math.random() * 0.5); s.stop(t + dur + 0.05);
  }
  function tone(type, f0, f1, dur, vol, when = 0) {
    const t = ac.currentTime + when, o = ac.createOscillator(), g = ac.createGain();
    o.type = type;
    o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur);
    g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    o.connect(g); g.connect(out);
    o.start(t); o.stop(t + dur + 0.05);
  }
  function groan(v) {
    const t = ac.currentTime, base = 55 + Math.random() * 45;
    const o = ac.createOscillator(), lfo = ac.createOscillator(), lg = ac.createGain(), f = ac.createBiquadFilter(), g = ac.createGain();
    o.type = 'sawtooth';
    o.frequency.setValueAtTime(base, t);
    o.frequency.linearRampToValueAtTime(base * (0.7 + Math.random() * 0.5), t + 0.9);
    lfo.frequency.value = 5 + Math.random() * 4; lg.gain.value = base * 0.06;
    lfo.connect(lg); lg.connect(o.frequency);
    f.type = 'lowpass'; f.frequency.value = 380 + Math.random() * 200; f.Q.value = 4;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(Math.max(0.002, 0.25 * v), t + 0.2);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 1.0);
    o.connect(f); f.connect(g); g.connect(out);
    o.start(t); lfo.start(t); o.stop(t + 1.05); lfo.stop(t + 1.05);
  }
  const P = {
    pistol() { burst(0.18, 2200, 0.7, 0.9); tone('square', 180, 60, 0.08, 0.25); },
    smg() { burst(0.1, 2600, 0.8, 0.6); tone('square', 160, 70, 0.05, 0.15); },
    shotgun() { burst(0.4, 1200, 0.6, 1.2); tone('sine', 120, 40, 0.25, 0.6); },
    rifle() { burst(0.5, 3000, 0.5, 1.1); tone('sawtooth', 220, 40, 0.18, 0.35); },
    empty() { tone('square', 1400, 1200, 0.03, 0.15); },
    reload() { tone('square', 900, 700, 0.03, 0.12); tone('square', 600, 500, 0.04, 0.14, 0.18); },
    hit() { burst(0.07, 600, 1.5, 0.35, 'bandpass'); },
    hurt() { tone('sawtooth', 300, 90, 0.25, 0.35); },
    pick() { tone('sine', 660, 660, 0.08, 0.25); tone('sine', 990, 990, 0.12, 0.22, 0.08); },
    boom() { burst(1.2, 500, 0.5, 1.6); tone('sine', 90, 25, 0.9, 0.9); },
    groan,
    wave() { tone('sawtooth', 110, 108, 0.7, 0.3); tone('sawtooth', 147, 145, 0.9, 0.25, 0.35); },
    clear() { tone('triangle', 523, 523, 0.15, 0.25); tone('triangle', 659, 659, 0.15, 0.25, 0.12); tone('triangle', 784, 784, 0.3, 0.25, 0.24); },
    search() { burst(0.15, 900, 1, 0.12, 'bandpass'); },
    spit() { burst(0.2, 700, 3, 0.3, 'bandpass'); },
  };
  return {
    init,
    play(name, v = 1) { if (!ready()) return; try { P[name](v); } catch (e) { /* ignore audio hiccups */ } },
    toggle() {
      muted = !muted;
      try { localStorage.setItem('shambletown.muted', muted ? '1' : '0'); } catch (e) { /* storage unavailable */ }
      return muted;
    },
    get muted() { return muted; },
  };
})();
