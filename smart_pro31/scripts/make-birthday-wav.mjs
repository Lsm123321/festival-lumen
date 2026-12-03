import { writeFile } from 'node:fs/promises';
import { BIRTHDAY_AUDIO_URL, BIRTHDAY_SECONDS, birthdayNotes } from '../src/birthday-melody.js';

const sampleRate = 44100;
const mix = new Float64Array(Math.round(BIRTHDAY_SECONDS * sampleRate));
const tau = Math.PI * 2;
const partials = [1, .34, .145, .069, .034, .014];

function strike({ midi, start, hold }, velocity) {
  const first = Math.round(start * sampleRate);
  const count = Math.min(mix.length - first, Math.ceil((hold + .66) * sampleRate));
  const hz = 440 * 2 ** ((midi - 69) / 12);
  // 高频比基音衰减更快，微微错开的琴弦让长音有自然的拍频。
  const modes = partials.map((weight, index) => {
    const n = index + 1;
    return { weight, frequency: tau * hz * n * Math.sqrt(1 + .00019 * n * n), decay: 1.45 + index * 1.18 + (midi - 60) * .025 };
  });
  for (let i = 0; i < count; i++) {
    const t = i / sampleRate;
    const attack = Math.min(1, t / .012);
    const release = Math.exp(-Math.max(0, t - hold) * 12);
    const tail = Math.min(1, (count - i - 1) / (sampleRate * .02));
    let sample = 0;
    for (const { weight, frequency, decay } of modes) {
      sample += weight * Math.exp(-decay * t) * (Math.sin(frequency * t) + .34 * Math.sin(frequency * 1.0018 * t));
    }
    mix[first + i] += sample * attack * release * tail * velocity;
  }
}

for (const note of birthdayNotes) {
  const dynamics = [ .94, .82, 1, .93, 1.02, .91 ];
  strike(note, .34 * dynamics[note.id % dynamics.length]);
}

// 左手只在和声重心出现，让主旋律的起音保持清晰。
const accompaniment = [
  [2, 48, 55, 64], [4, 48, 55], [5, 43, 53, 59],
  [8, 43, 55, 59], [10, 43, 53], [11, 48, 55, 64],
  [14, 48, 55, 64], [16, 48, 55], [17, 45, 52, 60],
  [20, 41, 48, 57], [22, 48, 55, 64], [23, 43, 53, 59], [24, 48, 55, 64],
];
for (const [index, ...pitches] of accompaniment) {
  const { start } = birthdayNotes[index];
  pitches.forEach((midi, voice) => strike({ midi, start: start + voice * .019, hold: index === 24 ? 1.48 : .76 }, voice === 0 ? .13 : .052));
}

// 两次轻声反射只读原始混音，不反馈到下一次回声。
const reflectionA = Math.round(.043 * sampleRate), reflectionB = Math.round(.087 * sampleRate);
let peak = 0;
for (let i = mix.length - 1; i >= 0; i--) {
  const fade = Math.min(1, (mix.length - i - 1) / (.16 * sampleRate));
  mix[i] = fade * (mix[i] + .12 * (mix[i - reflectionA] ?? 0) + .068 * (mix[i - reflectionB] ?? 0));
  peak = Math.max(peak, Math.abs(mix[i]));
}

const dataSize = mix.length * 2;
const wav = Buffer.alloc(44 + dataSize);
wav.write('RIFF', 0); wav.writeUInt32LE(36 + dataSize, 4);
wav.write('WAVEfmt ', 8); wav.writeUInt32LE(16, 16);
wav.writeUInt16LE(1, 20); wav.writeUInt16LE(1, 22);
wav.writeUInt32LE(sampleRate, 24); wav.writeUInt32LE(sampleRate * 2, 28);
wav.writeUInt16LE(2, 32); wav.writeUInt16LE(16, 34);
wav.write('data', 36); wav.writeUInt32LE(dataSize, 40);
for (let i = 0; i < mix.length; i++) wav.writeInt16LE(Math.round(mix[i] * 32767 * .72 / peak), 44 + i * 2);

const output = new URL(`..${BIRTHDAY_AUDIO_URL}`, import.meta.url);
await writeFile(output, wav);
console.log(`Wrote ${BIRTHDAY_SECONDS}s PCM WAV: ${output.pathname}`);
