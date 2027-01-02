/** The sounds of the game are made in the browser: no files to load. */
export function makeSound() {
  let ctx: AudioContext | null = null;
  let out: GainNode | null = null;
  let noise: AudioBuffer | null = null;
  let on = true;
  let note = 0;
  let noteAt = 0;

  function ready() {
    if (!on) return null;
    if (!ctx) {
      const Make =
        window.AudioContext ??
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!Make) return null;
      ctx = new Make();
      out = ctx.createGain();
      out.gain.value = 0.5;
      out.connect(ctx.destination);
      noise = ctx.createBuffer(1, ctx.sampleRate * 0.5, ctx.sampleRate);
      const d = noise.getChannelData(0);
      for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    }
    if (ctx.state === "suspended") void ctx.resume().catch(() => null);
    return ctx;
  }

  function tone(
    hz: number,
    to: number,
    time: number,
    gain: number,
    type: OscillatorType = "sine",
    wait = 0,
  ) {
    const c = ready();
    if (!c || !out) return;
    const t = c.currentTime + wait;
    const o = c.createOscillator();
    const g = c.createGain();
    o.type = type;
    o.frequency.setValueAtTime(hz, t);
    o.frequency.exponentialRampToValueAtTime(to, t + time);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(gain, t + 0.008);
    g.gain.exponentialRampToValueAtTime(0.0001, t + time);
    o.connect(g).connect(out);
    o.start(t);
    o.stop(t + time + 0.02);
  }

  function hush(hz: number, time: number, gain: number, type: BiquadFilterType = "lowpass") {
    const c = ready();
    if (!c || !out || !noise) return;
    const s = c.createBufferSource();
    const f = c.createBiquadFilter();
    const g = c.createGain();
    s.buffer = noise;
    f.type = type;
    f.frequency.value = hz;
    g.gain.setValueAtTime(gain, c.currentTime);
    g.gain.exponentialRampToValueAtTime(0.0001, c.currentTime + time);
    s.connect(f).connect(g).connect(out);
    s.start(0, Math.random() * 0.2, time);
  }

  // The five notes of a komuz: coins in a row climb them.
  const scale = [523.25, 587.33, 698.46, 783.99, 880, 1046.5, 1174.66, 1396.91];
  return {
    set(v: boolean) {
      on = v;
      if (!v && ctx) void ctx.suspend().catch(() => null);
      if (v && ctx) void ctx.resume().catch(() => null);
    },
    /** The first tap lets the browser play. */
    wake: () => void ready(),
    hoof: (strong: boolean) => {
      hush(strong ? 320 : 240, 0.07, strong ? 0.34 : 0.2);
      tone(strong ? 120 : 95, 55, 0.06, strong ? 0.22 : 0.13);
    },
    coin() {
      const now = performance.now();
      note = now - noteAt < 450 ? Math.min(note + 1, scale.length - 1) : 0;
      noteAt = now;
      tone(scale[note]!, scale[note]!, 0.16, 0.16, "triangle");
      tone(scale[note]! * 2, scale[note]! * 2, 0.1, 0.05);
    },
    jump: () => tone(260, 520, 0.18, 0.12, "triangle"),
    land: () => hush(260, 0.12, 0.4),
    duck: () => hush(900, 0.16, 0.14, "bandpass"),
    turn: () => hush(1400, 0.09, 0.08, "bandpass"),
    power: () =>
      [0, 0.08, 0.16].forEach((w, i) =>
        tone([587, 784, 1175][i]!, [587, 784, 1175][i]!, 0.26, 0.15, "triangle", w),
      ),
    saved() {
      hush(700, 0.3, 0.4);
      tone(880, 300, 0.35, 0.16, "triangle");
    },
    /** A sheep: a voice that shakes, each a little different. */
    baa(gain = 0.05) {
      const c = ready();
      if (!c || !out) return;
      const t = c.currentTime;
      const time = 0.32 + Math.random() * 0.2;
      const o = c.createOscillator();
      const shake = c.createOscillator();
      const depth = c.createGain();
      const f = c.createBiquadFilter();
      const g = c.createGain();
      o.type = "sawtooth";
      o.frequency.setValueAtTime(330 + Math.random() * 190, t);
      o.frequency.linearRampToValueAtTime(290, t + time);
      shake.frequency.value = 15;
      depth.gain.value = 26;
      shake.connect(depth).connect(o.frequency);
      f.type = "bandpass";
      f.frequency.value = 1150;
      f.Q.value = 1.4;
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(gain, t + 0.04);
      g.gain.setValueAtTime(gain, t + time * 0.6);
      g.gain.exponentialRampToValueAtTime(0.0001, t + time);
      o.connect(f).connect(g).connect(out);
      for (const x of [o, shake]) {
        x.start(t);
        x.stop(t + time + 0.02);
      }
    },
    howl() {
      tone(290, 560, 0.5, 0.13);
      tone(560, 540, 0.7, 0.13, "sine", 0.48);
      tone(540, 320, 0.7, 0.1, "sine", 1.15);
    },
    bark: () => [0, 0.17].forEach((w) => tone(420, 190, 0.1, 0.22, "square", w)),
    over() {
      hush(420, 0.45, 0.6);
      tone(300, 90, 0.5, 0.22, "triangle");
    },
    dispose() {
      if (ctx) void ctx.close().catch(() => null);
      ctx = out = null;
    },
  };
}
