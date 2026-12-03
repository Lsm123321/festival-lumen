export const BIRTHDAY_SECONDS = 23.85;
export const BIRTHDAY_AUDIO_URL = '/src/media/birthday.wav';

const PICKUP_SECONDS = .24;
const BEAT_SECONDS = .975;

// 公版《生日快乐》旋律。起拍用拍数表示，合成脚本和舞台按同一时间换算。
export const birthdayNotes = [
  [0, 67, .38], [.5, 67, .38], [1, 69], [2, 67], [3, 72], [4, 71, 1.75],
  [6, 67, .38], [6.5, 67, .38], [7, 69], [8, 67], [9, 74], [10, 72, 1.75],
  [12, 67, .38], [12.5, 67, .38], [13, 79], [14, 76], [15, 72], [16, 71], [17, 69],
  [18, 77, .38], [18.5, 77, .38], [19, 76], [20, 72], [21, 74], [22, 72, 1.55],
].map(([beat, midi, held = .8], id) => ({
  id,
  midi,
  start: PICKUP_SECONDS + beat * BEAT_SECONDS,
  hold: held * BEAT_SECONDS,
}));

const FLOAT_SECONDS = 1.75;

export function floatingNotesAt(time, enabled) {
  if (!enabled || !Number.isFinite(time) || time < 0 || time >= BIRTHDAY_SECONDS) return [];
  // 直接算当前可见的音符。掉帧、暂停或跳转不会积攒一串待发的动画。
  const notes = [];
  for (const { id, midi, start } of birthdayNotes) {
    if (time < start) break;
    const progress = (time - start) / FLOAT_SECONDS;
    if (progress < 1) notes.push({ id, midi, progress });
  }
  return notes;
}
