/**
 * A short, soft sleigh-bell "Jingle Bells" (the 1857 melody, public domain),
 * synthesised with the Web Audio API — no audio file. Browsers only allow sound
 * after the person has interacted with the site; if audio is still locked this
 * quietly does nothing.
 */

// "Jingle bells, jingle bells, jingle all the way" — [note frequency in Hz, beats]
const E5 = 659.25;
const G5 = 783.99;
const C5 = 523.25;
const D5 = 587.33;
const MELODY: [number, number][] = [
  [E5, 1], [E5, 1], [E5, 2],
  [E5, 1], [E5, 1], [E5, 2],
  [E5, 1], [G5, 1], [C5, 1.5], [D5, 0.5],
  [E5, 3],
];
const BEAT = 0.2; // seconds

export async function playJingle(volume = 0.16): Promise<boolean> {
  const Ctx = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctx) return false;
  const ctx = new Ctx();
  try {
    if (ctx.state !== 'running') await ctx.resume();
  } catch {
    /* ignored */
  }
  if (ctx.state !== 'running') {
    void ctx.close();
    return false; // autoplay still blocked — stay silent
  }

  const master = ctx.createGain();
  master.gain.value = volume;
  master.connect(ctx.destination);

  // Shared noise buffer for the sleigh-bell shimmer.
  const noise = ctx.createBuffer(1, Math.floor(ctx.sampleRate * 0.25), ctx.sampleRate);
  const data = noise.getChannelData(0);
  for (let i = 0; i < data.length; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / data.length);

  const bell = (freq: number, at: number, length: number) => {
    // A bell: fundamental plus inharmonic partials, each fading fast.
    for (const [ratio, amp, decay] of [[1, 0.6, 1], [2.76, 0.25, 0.6], [5.4, 0.12, 0.35]] as const) {
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.value = freq * ratio;
      g.gain.setValueAtTime(0, at);
      g.gain.linearRampToValueAtTime(amp, at + 0.005);
      g.gain.exponentialRampToValueAtTime(0.0001, at + Math.max(0.25, length) * decay + 0.15);
      osc.connect(g).connect(master);
      osc.start(at);
      osc.stop(at + length + 0.4);
    }
    // Jingle shimmer
    const src = ctx.createBufferSource();
    src.buffer = noise;
    const band = ctx.createBiquadFilter();
    band.type = 'bandpass';
    band.frequency.value = 7000;
    band.Q.value = 1.2;
    const g = ctx.createGain();
    g.gain.value = 0.18;
    src.connect(band).connect(g).connect(master);
    src.start(at);
  };

  let t = ctx.currentTime + 0.05;
  for (const [freq, beats] of MELODY) {
    bell(freq, t, beats * BEAT);
    t += beats * BEAT;
  }
  master.gain.setValueAtTime(volume, t);
  master.gain.linearRampToValueAtTime(0, t + 0.6);
  window.setTimeout(() => void ctx.close(), (t - ctx.currentTime + 0.8) * 1000);
  return true;
}
