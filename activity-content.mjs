export const contentGroups = [
  { title: '粒子生日', fields: [
    { key: 'birthdayTitle', label: '生日页主标题', max: 18, example: '生日快乐' },
    { key: 'birthdayNote', label: '标题下的短句', max: 48, example: '把今天，过成喜欢的一页。' },
    { key: 'birthdayDedication', label: '默认题赠', max: 120, example: '不知道你今年许什么愿，反正蛋糕先给你备上了。' },
    { key: 'letterText', label: '演出手写信', max: 80, lines: 4, multiline: true, example: '愿你新的一岁，\n有热汤暖胃，有晚风解乏。\n忙碌有收获，平凡有亮光。\n生日快乐，愿你尽情向前。' },
    { key: 'finaleText', label: '终章粒子文字', max: 16, lines: 2, multiline: true, example: '生日快乐' },
    { key: 'wishes', label: '随机祝福池', max: 64, lines: 16, list: true, example: '愿新的一岁，常遇好事。\n愿今天蛋糕切大块一点。' },
  ] },
  { title: '老虎机', fields: [
    { key: 'arcadeBlessings', label: '祝福滚屏', max: 40, lines: 10, list: true, example: '愿每次赶路，都能碰巧遇到绿灯。\n愿你喜欢的歌，总在需要它时响起。' },
    { key: 'arcadeFinale', label: '滚屏结束标题', max: 24, example: '生日快乐' },
    { key: 'arcadeTicket', label: '普通票根短句', max: 64, example: '生日特别发行' },
    { key: 'arcadeBlessedTicket', label: '御印加持票根短句', max: 64, example: '御印加持 · 愿你每一步都遇见好运' },
  ] },
  { title: '御印流光', fields: [
    { key: 'jadeTitle', label: '御印标题', max: 32, example: '我命由我不由天' },
    { key: 'jadeMessage', label: '加持文案', max: 100, example: '御印已落，幸运加持已生效。' },
    { key: 'jadeHint', label: '引导短句', max: 100, example: '下次进入「幸运时刻」，留意票根上的额外祝福。' },
  ] },
];

export function normalizeActivityContent(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new Error('文案配置需要一个对象。');
  const fields = contentGroups.flatMap(group => group.fields);
  const normalized = {};
  const count = value => Array.from(value).length;
  for (const key of Object.keys(input)) {
    if (!fields.some(field => field.key === key)) throw new Error('存在未知的文案字段。');
  }
  for (const field of fields) {
    if (!Object.hasOwn(input, field.key)) continue;
    const value = input[field.key];
    if (field.list) {
      if (!Array.isArray(value) || value.length > field.lines || value.some(line => typeof line !== 'string' || /[\r\n]/.test(line) || count(line.trim()) > field.max)) {
        throw new Error(`${field.label}最多 ${field.lines} 行，每行最多 ${field.max} 字。`);
      }
      const lines = [...new Set(value.map(line => line.trim()).filter(Boolean))];
      if (lines.length) normalized[field.key] = lines;
      continue;
    }
    if (typeof value !== 'string') throw new Error(`${field.label}需要填写文本。`);
    const text = value.replace(/\r\n?/g, '\n').trim();
    if (count(text) > field.max || text.split('\n').length > (field.lines ?? 1)) {
      throw new Error(`${field.label}最多 ${field.max} 字，${field.lines ?? 1} 行。`);
    }
    if (text) normalized[field.key] = text;
  }
  if (new TextEncoder().encode(JSON.stringify(normalized)).length > 7000) throw new Error('活动文案总量过长，请缩短部分字段。');
  return normalized;
}
