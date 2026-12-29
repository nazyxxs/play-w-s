// Звуки синтезуються на льоту, тож жодних файлів завантажувати не треба.
import { look } from './look.js';

let ctx;
/** Телефон дозволяє звук лише після першого дотику. */
export function unlock() {
  try { ctx ??= new AudioContext(); if (ctx.state === 'suspended') ctx.resume(); } catch { /* без звуку */ }
}

function knock(at, pitch, volume) {
  const t = ctx.currentTime + at;
  const body = ctx.createOscillator();
  const bodyGain = ctx.createGain();
  body.frequency.setValueAtTime(pitch, t);
  body.frequency.exponentialRampToValueAtTime(pitch * 0.6, t + 0.07);
  bodyGain.gain.setValueAtTime(volume, t);
  bodyGain.gain.exponentialRampToValueAtTime(0.001, t + 0.09);
  body.connect(bodyGain).connect(ctx.destination);
  body.start(t);
  body.stop(t + 0.1);
  const length = Math.floor(ctx.sampleRate * 0.03);
  const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
  buffer.getChannelData(0).forEach((_, i, d) => { d[i] = (Math.random() * 2 - 1) * (1 - i / length) ** 3; });
  const click = ctx.createBufferSource();
  const filter = ctx.createBiquadFilter();
  const clickGain = ctx.createGain();
  click.buffer = buffer;
  filter.type = 'bandpass';
  filter.frequency.value = pitch * 8;
  clickGain.gain.value = volume * 1.4;
  click.connect(filter).connect(clickGain).connect(ctx.destination);
  click.start(t);
}

function note(at, freq, length = 0.22, volume = 0.13) {
  const t = ctx.currentTime + at;
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = 'triangle';
  osc.frequency.value = freq;
  gain.gain.setValueAtTime(0.0001, t);
  gain.gain.exponentialRampToValueAtTime(volume, t + 0.012);
  gain.gain.exponentialRampToValueAtTime(0.0001, t + length);
  osc.connect(gain).connect(ctx.destination);
  osc.start(t);
  osc.stop(t + length);
}

const SOUNDS = {
  move: () => knock(0, 240, 0.4),
  hit: () => { knock(0, 200, 0.45); knock(0.075, 330, 0.4); },
  king: () => { knock(0, 240, 0.35); [523, 659, 784].forEach((f, i) => note(0.08 + i * 0.07, f)); },
  start: () => { note(0, 440); note(0.11, 587); },
  win: () => [523, 659, 784, 1047].forEach((f, i) => note(i * 0.1, f, 0.4)),
  lose: () => [440, 370, 294].forEach((f, i) => note(i * 0.15, f, 0.4)),
  draw: () => { note(0, 494, 0.35); note(0.16, 494, 0.35); },
};
export function play(name) {
  if (!look.sound || !ctx || ctx.state !== 'running') return;
  try { SOUNDS[name](); } catch { /* без звуку */ }
}
