const unit = n => Number.isFinite(n) ? Math.max(0, Math.min(1, n)) : 0;
const seconds = n => Number.isFinite(n) && n > 0 ? n : 0;
const silence = { bass: 0, mid: 0, high: 0 };

// Analyser 的最后一个 bin 紧邻 Nyquist；用 Hz 选区，换采样率也不会换声部。
export function spectrumBands(bins, sampleRate) {
  if (!bins?.length || !Number.isFinite(sampleRate) || sampleRate <= 0) return { ...silence };
  const binsPerHz = 2 * bins.length / sampleRate;
  function band(low, high) {
    const start = Math.ceil(low * binsPerHz), end = Math.min(bins.length, Math.ceil(high * binsPerHz));
    let sum = 0;
    for (let i = start; i < end; i++) sum += (bins[i] / 255) ** 2;
    return end > start ? unit(Math.sqrt(sum / (end - start))) : 0;
  }
  return { bass: band(40, 250), mid: band(250, 2400), high: band(2400, 12000) };
}

// dt 均为秒。指数包络让 30 Hz 和 120 Hz 下的动作有相同的攻释时间。
export function nextRhythm(previous, bands, dt) {
  const p = previous ?? silence, step = seconds(dt);
  function envelope(name) {
    const target = unit(bands[name]), tau = target > p[name] ? .035 : .19;
    return target + (p[name] - target) * Math.exp(-step / tau);
  }
  const bass = unit(bands.bass), cooldown = Math.max(0, (p.cooldown ?? 0) - step);
  const rise = bass - (p.lastBass ?? 0);
  const hit = step > 0 && cooldown === 0 && bass > .16 && rise > .055;
  return {
    bass: envelope('bass'), mid: envelope('mid'), high: envelope('high'),
    beat: hit ? unit(bass + rise) : (p.beat ?? 0) * Math.exp(-step / .075),
    lastBass: bass, cooldown: hit ? .20 : cooldown,
  };
}

export function microphoneLevel(wave, db, sampleRate) {
  let mean = 0, variance = 0;
  if (wave?.length) {
    for (const v of wave) mean += v;
    mean /= wave.length;
    for (const v of wave) variance += (v - mean) ** 2;
  }
  // 气流通常占据相邻的一片频率。均值/峰值可排除单频提示音，单凭音量则做不到。
  const binsPerHz = 2 * (db?.length ?? 0) / sampleRate;
  const start = Math.ceil(80 * binsPerHz), end = Math.min(db?.length ?? 0, Math.ceil(1600 * binsPerHz));
  let peak = 0, sum = 0;
  for (let i = start; i < end; i++) {
    const magnitude = Number.isFinite(db[i]) ? 10 ** (db[i] / 20) : 0;
    sum += magnitude; peak = Math.max(peak, magnitude);
  }
  return { rms: unit(Math.sqrt(variance / (wave?.length || 1))), air: peak ? unit(sum / ((end - start) * peak)) : 0 };
}

export function nextBlow(previous, level, dt) {
  const rms = unit(level.rms), p = previous ?? { elapsed: 0, floor: rms, held: 0, blown: false };
  if (p.blown) return p;
  // 切回后台标签的大时间差不是持续吹气的证据，必须重新积累连续帧。
  const step = seconds(dt) <= .15 ? seconds(dt) : 0;
  const elapsed = p.elapsed + step;
  if (p.elapsed < .65) {
    const floor = elapsed ? p.floor + (rms - p.floor) * step / elapsed : rms;
    return { elapsed, floor, held: 0, blown: false };
  }
  const loud = rms > Math.max(.025, p.floor * 1.9 + .012);
  const held = loud && level.air >= .18 && step ? p.held + step : 0;
  const floor = loud ? p.floor : p.floor + (rms - p.floor) * (1 - Math.exp(-step / 3));
  return { elapsed, floor, held, blown: held >= .28 };
}
