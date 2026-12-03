import { contentGroups, normalizeActivityContent } from './activity-content.mjs';

const $ = selector => document.querySelector(selector);
const content = $('#admin-content');
const settingsForm = $('#settings-form');
const createForm = $('#create-form');
const pageStatus = $('#admin-status');
const retry = $('#admin-retry');
const guestList = $('#guest-list');
const passwordPanel = $('#new-password');
const passwordValue = $('#password-value');
let leaving = false;
let clockOffset = 0;
let savedUnlockAt;
let savedUnlockInput;
const activityForm = $('#activity-form');
const arcadeForm = $('#arcade-form');
const arcadeFields = $('#arcade-fields');
const arcadeStatus = $('#arcade-status');
const resetDialog = $('#reset-dialog');
const prizeIds = ['tea', 'jukebox', 'cake', 'weekend', 'luck'];
const totalBps = 10_000;
const maxDraws = 10_000;
const maxPresets = 100;
const jadeLabels = { none: 'None', pending: 'Pending', fulfilled: 'Fulfilled' };
const prizeTitles = new Map();
const activityInputs = new Map();
for (const [index, group] of contentGroups.entries()) {
  const section = document.createElement('details');
  section.className = 'activity-group';
  section.open = index === 0;
  const title = document.createElement('summary');
  title.textContent = group.title;
  const fields = document.createElement('div');
  fields.className = 'activity-group-fields';
  for (const field of group.fields) {
    const label = document.createElement('label');
    label.className = 'field activity-field';
    label.append(field.label);
    const input = document.createElement(field.multiline || field.list ? 'textarea' : 'input');
    input.name = field.key;
    input.placeholder = field.example;
    if (input.tagName === 'TEXTAREA') input.rows = Math.min(field.lines, 5);
    const hint = document.createElement('small');
    hint.textContent = field.list ? `每行一句，最多 ${field.lines} 句，每句 ${field.max} 字` : `最多 ${field.max} 字${field.lines ? `、${field.lines} 行` : ''}`;
    label.append(input, hint);
    fields.append(label);
    activityInputs.set(field.key, { input, field });
  }
  section.append(title, fields);
  $('#activity-fields').append(section);
}

function fillActivity(values = {}) {
  for (const [key, { input, field }] of activityInputs) {
    input.value = field.list ? (values[key] ?? []).join('\n') : values[key] ?? '';
  }
}

function updateUnlockHint() {
  const value = settingsForm.elements.unlockAt.value;
  const deadline = value === savedUnlockInput ? Date.parse(savedUnlockAt) : Date.parse(value);
  const message = !Number.isFinite(deadline) ? '请输入有效的本地截止时间。'
    : deadline === Date.parse(savedUnlockAt) ? '截止时间未改变。只修改文案不会重播倒计时。'
    : deadline <= Date.now() + clockOffset ? '保存后，来宾会重新播放倒计时，倒计时直接归零，无需等待。'
    : '保存后，来宾会重新播放倒计时，并等到新的截止时间。';
  const hint = $('#unlock-hint');
  if (hint.textContent !== message) hint.textContent = message;
}
settingsForm.elements.unlockAt.addEventListener('input', updateUnlockHint);

function announce(node, message, state = '') {
  node.textContent = message;
  node.dataset.state = state;
}

async function api(path, method = 'GET', data) {
  const response = await fetch(path, {
    method, credentials: 'same-origin', cache: 'no-store', signal: AbortSignal.timeout(10000),
    ...(data === undefined ? {} : {
      headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data)
    })
  });
  if (response.status === 401 || response.status === 403) {
    leaving = true;
    location.replace(response.status === 401 || path === '/api/logout' ? '/login' : '/');
    throw new Error('Session no longer available.');
  }
  if (!response.ok) {
    const details = await response.json().catch(() => null);
    if (typeof details?.error === 'string' && details.error.trim()) throw new Error(details.error);
    if (response.status === 409 && method === 'POST' && path === '/api/admin/guests') {
      throw new Error('This username already exists.');
    }
    if (response.status === 400 || response.status === 422) throw new Error('Check the values and try again.');
    throw new Error('The server could not complete this request.');
  }
  if (method === 'GET' || response.headers.get('Content-Type')?.includes('application/json')) {
    return response.json();
  }
}

function showError(node, error) {
  if (leaving) return;
  announce(node, error instanceof TypeError || error.name === 'TimeoutError'
    ? 'Could not reach the server. Try again.' : error.message, 'error');
}

async function action(button, status, pending, work) {
  if (button.disabled || leaving) return;
  button.disabled = true;
  announce(status, pending);
  try { await work(); }
  catch (error) { showError(status, error); }
  finally { if (!leaving) button.disabled = false; }
}

// datetime-local 不携带时区。按管理员当前时区展示，再转回 API 所需的 ISO 时间。
function toLocalInput(iso) {
  const date = new Date(iso);
  if (!Number.isFinite(date.getTime())) return '';
  return new Date(date.getTime() - date.getTimezoneOffset() * 60000).toISOString().slice(0, 19);
}

const wishInbox = '/api/admin/wishes';
const wishFilter = $('#wish-filter');
const wishList = $('#wish-list');
const wishStatus = $('#wish-status');
const wishResult = $('#wish-result');
const wishPrev = $('#wish-prev');
const wishNext = $('#wish-next');
const wishRefresh = $('#wish-refresh');
const wishLabels = { pending: 'Pending', approved: 'Approved', rejected: 'Rejected' };
const wishDate = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' });
const wishDrafts = new Map();
let wishRows = new Map();
let wishView = { filter: 'pending', page: 0, hasMore: false };
let wishLoad = 0;
let countRequest = 0;
let countShown = 0;
let pollingWishes = false;

async function fetchWishes(filter, page) {
  const request = ++countRequest;
  const result = await api(`${wishInbox}?status=${filter}&page=${page}`);
  if (request > countShown && Number.isSafeInteger(result.pendingCount)) {
    countShown = request;
    const count = $('#wish-pending-count');
    const label = `Pending: ${result.pendingCount}`;
    if (count.textContent !== label) count.textContent = label;
  }
  return result;
}

async function pollWishCount() {
  // 后台只更新计数，审核输入、键盘焦点和展开的历史照常保留。
  if (leaving || content.hidden || document.hidden || pollingWishes) return;
  pollingWishes = true;
  try { await fetchWishes('pending', 0); }
  catch { /* 保留上次的计数，手动刷新会显示具体错误。 */ }
  finally { pollingWishes = false; }
}

function wishTimes({ submittedAt, reviewedAt }) {
  const format = value => value != null && Number.isFinite(new Date(value).getTime())
    ? wishDate.format(new Date(value)) : null;
  const submitted = format(submittedAt);
  const reviewed = format(reviewedAt);
  return [submitted && `Submitted ${submitted}`, reviewed && `Reviewed ${reviewed}`].filter(Boolean).join(' · ');
}

function showWishReason(node, reason) {
  node.hidden = !reason;
  node.textContent = reason ? `Rejection reason: ${reason}` : '';
}

function makeWishRow(wish, key) {
  const item = $('#wish-template').content.firstElementChild.cloneNode(true);
  const find = selector => item.querySelector(selector);
  const heading = find('.wish-guest');
  heading.textContent = `${wish.name} (${wish.username})`;
  heading.tabIndex = -1;
  const badge = find('.wish-state');
  badge.dataset.state = wish.status;
  badge.textContent = wishLabels[wish.status];
  find('.wish-ticket').textContent = `Ticket #${wish.number} · ${wish.title} · Version ${wish.version}`;
  find('.wish-times').textContent = wishTimes(wish);
  find('.wish-text').textContent = wish.text;
  showWishReason(find('.wish-reason'), wish.reason);

  const url = `${wishInbox}/${encodeURIComponent(wish.ticketId)}`;
  const details = find('.wish-history');
  const historyStatus = details.querySelector('.status');
  const historyRetry = find('.wish-history-retry');
  let historyLoaded = false;
  let historyLoading = false;
  async function loadHistory() {
    if (historyLoaded || historyLoading || leaving) return;
    historyLoading = true;
    historyRetry.disabled = true;
    announce(historyStatus, 'Loading version history...');
    try {
      const { history } = await api(url);
      const versions = history.map(entry => {
        const row = document.createElement('li');
        const label = document.createElement('strong');
        const times = document.createElement('p');
        const text = document.createElement('p');
        const reason = document.createElement('p');
        label.textContent = `Version ${entry.version} · ${wishLabels[entry.status]}`;
        times.className = 'wish-times';
        times.textContent = wishTimes(entry);
        text.className = 'wish-text';
        text.textContent = entry.text;
        reason.className = 'wish-reason';
        showWishReason(reason, entry.reason);
        row.append(label, times, text, reason);
        return row;
      });
      find('.wish-versions').replaceChildren(...versions);
      historyLoaded = true;
      if (historyRetry === document.activeElement || (document.activeElement === document.body && historyRetry.hidden)) {
        details.querySelector('summary').focus();
      }
      historyRetry.hidden = true;
      announce(historyStatus, versions.length ? '' : 'No versions available.');
    } catch (error) {
      showError(historyStatus, error);
      historyRetry.hidden = false;
    } finally {
      historyLoading = false;
      historyRetry.disabled = false;
    }
  }
  details.addEventListener('toggle', () => { if (details.open) void loadHistory(); });
  historyRetry.addEventListener('click', loadHistory);

  const form = find('.wish-review');
  if (wish.status !== 'pending') return item;
  form.hidden = false;
  const fieldset = form.querySelector('fieldset');
  const reason = form.elements.reason;
  const status = form.querySelector('.status');
  const draft = wishDrafts.get(key) ?? { reason: '' };
  reason.value = draft.reason;
  fieldset.disabled = Boolean(draft.busy);
  reason.addEventListener('input', () => {
    draft.reason = reason.value;
    wishDrafts.set(key, draft);
    reason.removeAttribute('aria-invalid');
    if (status.dataset.state === 'error') announce(status, '');
  });
  form.addEventListener('submit', async event => {
    event.preventDefault();
    if (draft.busy || leaving) return;
    const button = event.submitter;
    const decision = button?.value;
    if (decision !== 'approved' && decision !== 'rejected') return;
    const note = decision === 'rejected' ? reason.value.trim() : '';
    reason.removeAttribute('aria-invalid');
    // 与服务端一致按 Unicode 码点计数，表情只算一个字符。
    if (decision === 'rejected' && (!note || Array.from(note).length > 300)) {
      reason.setAttribute('aria-invalid', 'true');
      announce(status, 'Enter a rejection reason of 1–300 characters.', 'error');
      reason.focus();
      return;
    }
    // 相同审核失败重试时沿用请求号，避免网络超时后重复执行。
    if (draft.request?.decision !== decision || draft.request?.reason !== note) {
      draft.request = { version: wish.version, requestId: crypto.randomUUID(), decision, reason: note };
    }
    draft.busy = true;
    wishDrafts.set(key, draft);
    fieldset.disabled = true;
    announce(status, 'Saving review...');
    announce(wishResult, '');
    let saved;
    try {
      ({ wish: saved } = await api(url, 'POST', draft.request));
    } catch (error) {
      showError(status, error);
    } finally {
      draft.busy = false;
      fieldset.disabled = false;
      if (item.isConnected && !leaving && document.activeElement === document.body) button.focus();
    }
    if (!saved || leaving) return;
    wishDrafts.delete(key);
    const applied = saved.version === wish.version && saved.status === decision;
    announce(wishResult, applied ? `Wish ${wishLabels[decision].toLowerCase()}.` : 'The wish has a newer version.', 'success');
    // 先应用写入返回的状态。即使列表刷新失败，旧版本也不会继续显示审核按钮。
    const visible = wishRows.get(key);
    if (visible) {
      const focused = visible.node.contains(document.activeElement);
      if (wishView.filter === 'all' || wishView.filter === saved.status) {
        const nextWish = { ...wish, ...saved };
        const nextKey = wishRowKey(nextWish);
        const replacement = makeWishRow(nextWish, nextKey);
        visible.node.replaceWith(replacement);
        wishRows.set(nextKey, { node: replacement, value: JSON.stringify(nextWish) });
        if (nextKey !== key) wishRows.delete(key);
        if (focused) replacement.querySelector('.wish-guest').focus();
      } else {
        visible.node.remove();
        wishRows.delete(key);
        if (focused) wishRefresh.focus();
      }
    }
    void loadWishes(wishFilter.value, wishView.filter === wishFilter.value ? wishView.page : 0);
  });
  return item;
}

const wishRowKey = wish => `${wish.ticketId}:${wish.version}`;

function renderWishes(wishes) {
  const nextRows = new Map();
  let cursor = wishList.firstElementChild;
  const focused = document.activeElement;
  const hadFocus = wishList.contains(focused);
  for (const wish of wishes) {
    const key = wishRowKey(wish);
    const value = JSON.stringify(wish);
    const previous = wishRows.get(key);
    const node = previous?.value === value ? previous.node : makeWishRow(wish, key);
    if (wish.status !== 'pending') wishDrafts.delete(key);
    nextRows.set(key, { value, node });
    // 保留同版本、同内容的节点，手动刷新也不会重建正在编辑的表单。
    if (node !== cursor) wishList.insertBefore(node, cursor);
    cursor = node.nextElementSibling;
  }
  while (cursor) {
    const next = cursor.nextElementSibling;
    cursor.remove();
    cursor = next;
  }
  wishRows = nextRows;
  if (hadFocus && focused.isConnected) focused.focus({ preventScroll: true });
  else if (hadFocus) wishRefresh.focus();
}

async function loadWishes(filter = wishView.filter, page = wishView.page) {
  if (leaving) return;
  const request = ++wishLoad;
  announce(wishStatus, 'Loading wishes...');
  wishList.setAttribute('aria-busy', 'true');
  try {
    let result = await fetchWishes(filter, page);
    if (request !== wishLoad || leaving) return;
    // 删除或审核最后一项后，回到上一页，避免把空白页误当成筛选结果。
    while (page > 0 && !result.wishes.length) {
      result = await fetchWishes(filter, --page);
      if (request !== wishLoad || leaving) return;
    }
    wishView = { filter, page, hasMore: result.hasMore };
    renderWishes(result.wishes);
    $('#wish-empty').hidden = result.wishes.length !== 0;
    $('#wish-pages').hidden = !page && !result.hasMore;
    $('#wish-page').textContent = `Page ${page + 1}`;
    wishPrev.disabled = page === 0;
    wishNext.disabled = !result.hasMore;
    announce(wishStatus, '');
  } catch (error) {
    if (request === wishLoad) {
      wishFilter.value = wishView.filter;
      showError(wishStatus, error);
    }
  } finally {
    if (request === wishLoad) wishList.removeAttribute('aria-busy');
  }
}

wishFilter.addEventListener('change', () => void loadWishes(wishFilter.value, 0));
wishRefresh.addEventListener('click', () => void loadWishes(wishFilter.value, wishFilter.value === wishView.filter ? wishView.page : 0));
wishPrev.addEventListener('click', () => { if (wishView.page) void loadWishes(wishView.filter, wishView.page - 1); });
wishNext.addEventListener('click', () => { if (wishView.hasMore) void loadWishes(wishView.filter, wishView.page + 1); });
document.addEventListener('visibilitychange', () => void pollWishCount());
setInterval(() => {
  if (content.hidden || document.hidden || leaving) return;
  void pollWishCount();
  updateUnlockHint();
}, 15_000);

const formatOdds = bps => (bps / 100).toFixed(2);

function parseOdds(input) {
  // 直接从十进制文本组装基点，不用浮点乘法，也不静默舍入第三位小数。
  const match = /^(?=\d|[.,]\d)(\d{0,3})(?:[.,](\d{0,2}))?$/.exec(input.value.trim());
  if (!match) return null;
  const bps = Number(match[1]) * 100 + Number((match[2] ?? '').padEnd(2, '0'));
  return bps <= totalBps ? bps : null;
}

const prizeRows = prizeIds.map(id => {
  const node = $('#prize-template').content.firstElementChild.cloneNode(true);
  node.querySelector('.prize-id').textContent = id === 'luck' ? 'luck / Jackpot' : id;
  $('#arcade-prizes').append(node);
  return { id, title: node.querySelector('[name=title]'), content: node.querySelector('[name=content]'), odds: node.querySelector('[name=bps]') };
});

function updateOdds() {
  const values = prizeRows.map(({ odds }) => {
    const value = parseOdds(odds);
    odds.setCustomValidity(value === null && odds.value ? 'Enter a percentage from 0 to 100 with up to two decimals.' : '');
    return value;
  });
  let label = 'Enter five valid percentages to see the total.';
  let state = 'error';
  if (values.every(value => value !== null)) {
    const sum = values.reduce((total, bps) => total + bps, 0);
    const difference = totalBps - sum;
    label = difference === 0 ? 'Total: 100.00% / balanced'
      : `Total: ${formatOdds(sum)}% / ${formatOdds(Math.abs(difference))} percentage points ${difference > 0 ? 'short' : 'over'}`;
    if (!difference) state = 'success';
  }
  const total = $('#arcade-total');
  if (total.textContent !== label) announce(total, label, state);
  return state === 'success' ? values : null;
}

function fillArcade(rules) {
  // 读取失败或旧版接口缺字段时，不用零值覆盖现有奖池。
  const entries = new Map((rules?.prizes ?? []).map(prize => [prize.id, prize]));
  const available = Number.isInteger(rules?.pity) && prizeIds.every(id => entries.has(id));
  arcadeFields.disabled = !available;
  if (!available) {
    announce(arcadeStatus, 'Arcade draw rules are not available from the server.', 'error');
    return false;
  }
  arcadeForm.elements.pity.value = rules.pity;
  for (const { id, title, content, odds } of prizeRows) {
    const prize = entries.get(id);
    title.value = prize.title;
    content.value = prize.content;
    odds.value = formatOdds(prize.bps);
    prizeTitles.set(id, prize.title);
  }
  // 更新选项标签而不重建列表，保留其他访客尚未保存的编辑。
  for (const option of guestList.querySelectorAll('.preset-row option[value]')) {
    if (prizeTitles.has(option.value)) option.textContent = prizeOptionLabel(option.value);
  }
  updateOdds();
  return true;
}

function prizeOptionLabel(id) {
  return prizeTitles.get(id) ? `${prizeTitles.get(id)} (${id})` : id;
}

function validatePrizeCopy(input, max) {
  // 与服务端一样按 Unicode 码点计数，带表情的奖品文案不会被浏览器提前截断。
  const invalid = Array.from(input.value.trim()).length > max || /[\x00-\x1f\x7f]/.test(input.value);
  input.setCustomValidity(invalid ? `Enter one line of up to ${max} characters.` : '');
}

arcadeForm.addEventListener('input', event => {
  if (event.target.name === 'bps') updateOdds();
  if (event.target.name === 'title') validatePrizeCopy(event.target, 48);
  if (event.target.name === 'content') validatePrizeCopy(event.target, 160);
});
arcadeForm.addEventListener('submit', event => {
  event.preventDefault();
  if (arcadeFields.disabled || leaving) return;
  const values = updateOdds();
  if (!values) return announce(arcadeStatus, 'Set all five chances so they add up to 100%.', 'error');
  const payload = {
    pity: arcadeForm.elements.pity.valueAsNumber,
    prizes: prizeRows.map(({ id, title, content }, index) => ({ id, title: title.value, content: content.value, bps: values[index] }))
  };
  void action(arcadeForm.querySelector('button'), arcadeStatus, 'Saving draw rules...', async () => {
    arcadeFields.disabled = true;
    let available = true;
    try {
      const result = await api('/api/admin/arcade', 'PUT', payload);
      try {
        const saved = result?.arcade ?? (await api('/api/admin')).arcade;
        available = fillArcade(saved);
        if (available) announce(arcadeStatus, 'Draw rules saved.', 'success');
      } catch {
        if (!leaving) announce(arcadeStatus, 'Draw rules saved. Reload to verify the latest settings.');
      }
    } finally {
      if (!leaving) arcadeFields.disabled = !available;
    }
  }).then(() => {
    if (!leaving && document.activeElement === document.body) arcadeForm.querySelector('button').focus();
  });
});

function guestProgress(node, guest) {
  node.textContent = `${Array.isArray(guest.owned) ? guest.owned.length : 0} collected / Rev ${guest.revision ?? 0}`;
}

let confirmReset;
resetDialog.addEventListener('close', () => {
  const confirmed = resetDialog.returnValue === 'reset';
  const work = confirmReset;
  confirmReset = undefined;
  if (confirmed) work?.();
});

function appendGuest(guest) {
  const item = $('#guest-template').content.firstElementChild.cloneNode(true);
  const name = item.querySelector('.guest-name');
  const progress = item.querySelector('.guest-progress');
  const drawProgress = item.querySelector('.guest-draw-progress');
  const profile = item.querySelector('.guest-profile');
  const profileStatus = profile.querySelector('.status');
  const allowance = item.querySelector('.guest-arcade');
  const allowanceStatus = allowance.querySelector('.status');
  const presetList = allowance.querySelector('.preset-list');
  const add = allowance.querySelector('.add-preset');
  const reset = item.querySelector('.reset');
  const resetStatus = item.querySelector('.guest-reset .status');
  const url = `/api/admin/guests/${encodeURIComponent(guest.username)}`;
  let used = 0;
  let busy = false;

  function runGuestAction(button, status, pending, work) {
    if (busy || leaving) return;
    void action(button, status, pending, async () => {
      busy = true;
      profile.querySelector('fieldset').disabled = true;
      allowance.querySelector('fieldset').disabled = true;
      reset.disabled = true;
      try { await work(); }
      finally {
        busy = false;
        if (!leaving) {
          profile.querySelector('fieldset').disabled = false;
          allowance.querySelector('fieldset').disabled = false;
          reset.disabled = false;
        }
      }
    }).then(() => {
      if (!leaving && document.activeElement === document.body) button.focus();
    });
  }

  function syncPresetNumbers() {
    const inputs = [...presetList.querySelectorAll('input')];
    const counts = new Map();
    for (const input of inputs) {
      const number = input.valueAsNumber;
      if (Number.isInteger(number)) counts.set(number, (counts.get(number) ?? 0) + 1);
    }
    for (const input of inputs) {
      const number = input.valueAsNumber;
      input.setCustomValidity(counts.get(number) > 1 ? 'Only one prize can be preset for each draw number.' : '');
      input.closest('.preset-row').querySelector('.remove-preset').setAttribute('aria-label',
        Number.isInteger(number) ? `Remove preset for draw ${number}` : 'Remove preset');
    }
    add.disabled = inputs.length >= maxPresets;
    if (!add.disabled && allowanceStatus.dataset.state === 'limit') announce(allowanceStatus, '');
    return counts;
  }

  function addPreset(number, id = '') {
    const row = $('#preset-template').content.firstElementChild.cloneNode(true);
    const input = row.querySelector('input');
    const select = row.querySelector('select');
    input.value = number;
    select.add(new Option('Choose a prize', ''));
    for (const prizeId of prizeIds) select.add(new Option(prizeOptionLabel(prizeId), prizeId));
    select.value = id;
    input.addEventListener('input', syncPresetNumbers);
    row.querySelector('.remove-preset').addEventListener('click', () => {
      const adjacent = row.nextElementSibling ?? row.previousElementSibling;
      row.remove();
      syncPresetNumbers();
      (adjacent?.querySelector('input') ?? add).focus();
    });
    presetList.append(row);
    return input;
  }

  function showAllowance(state, fillEditor = false) {
    if (!state) return;
    const { total, remaining, presets, jade } = state;
    used = state.used;
    drawProgress.textContent = `${used} used / ${remaining} left`;
    for (const [key, value] of Object.entries({ total, used, remaining, jade: jadeLabels[jade] })) {
      allowance.querySelector(`[data-stat="${key}"]`).textContent = value;
    }
    if (fillEditor) {
      allowance.elements.total.value = total;
      presetList.replaceChildren();
      presets.forEach((id, index) => { if (id !== null) addPreset(index + 1, id); });
      syncPresetNumbers();
    }
    allowance.hidden = false;
  }

  async function refreshGuest(status, success, fillEditor = false) {
    try {
      const { guests } = await api('/api/admin');
      const updated = guests.find(entry => entry.username === guest.username);
      if (!updated?.arcade) throw new Error('Missing arcade summary');
      guestProgress(progress, updated);
      showAllowance(updated.arcade, fillEditor);
      announce(status, success, 'success');
    } catch {
      // 写入已经成功；只报告刷新失败，避免管理员重复提交或重置。
      if (!leaving) announce(status, `${success} The latest guest status could not be loaded. Reload to verify.`);
    }
  }

  name.textContent = guest.name;
  item.querySelector('.guest-username').textContent = guest.username;
  guestProgress(progress, guest);
  showAllowance(guest.arcade, true);
  profile.elements.name.value = guest.name;
  profile.elements.message.value = guest.message;
  profile.addEventListener('submit', event => {
    event.preventDefault();
    const values = { name: profile.elements.name.value.trim(), message: profile.elements.message.value };
    if (!values.name) return announce(profileStatus, 'Enter a display name.', 'error');
    runGuestAction(event.submitter ?? profile.querySelector('button'), profileStatus, 'Saving profile...', async () => {
      await api(url, 'PUT', values);
      name.textContent = values.name;
      announce(profileStatus, 'Profile saved.', 'success');
    });
  });
  add.addEventListener('click', () => {
    const taken = syncPresetNumbers();
    // 优先建议尚未进行的抽次；已用抽次也可以为下次重置预先配置。
    const numbers = Array.from({ length: maxPresets }, (_, index) => index + 1);
    const number = numbers.find(index => index > used && !taken.has(index)) ?? numbers.find(index => !taken.has(index));
    if (!number) return;
    const input = addPreset(number);
    syncPresetNumbers();
    if (add.disabled) announce(allowanceStatus, 'All 100 preset rows are in use.', 'limit');
    input.focus();
  });
  allowance.addEventListener('submit', event => {
    event.preventDefault();
    syncPresetNumbers();
    if (!allowance.reportValidity()) return;
    const entries = [...presetList.children].map(row => [row.querySelector('input').valueAsNumber, row.querySelector('select').value]);
    // API 按抽次索引读取，必须用 null 填满中间的空位，不能压缩数组。
    const presets = Array(Math.max(0, ...entries.map(([number]) => number))).fill(null);
    for (const [number, id] of entries) presets[number - 1] = id;
    const payload = { total: allowance.elements.total.valueAsNumber, presets };
    runGuestAction(event.submitter ?? allowance.querySelector('[type=submit]'), allowanceStatus, 'Saving allowance and presets...', async () => {
      const result = await api(`${url}/arcade`, 'PUT', payload);
      if (result?.arcade) {
        showAllowance(result.arcade, true);
        announce(allowanceStatus, 'Allowance and presets saved.', 'success');
      } else {
        await refreshGuest(allowanceStatus, 'Allowance and presets saved.', true);
      }
    });
  });
  reset.addEventListener('click', () => {
    if (busy || leaving || resetDialog.open) return;
    $('#reset-guest').textContent = guest.username;
    resetDialog.returnValue = '';
    confirmReset = () => runGuestAction(reset, resetStatus, 'Resetting play state...', async () => {
      await api(`${url}/reset`, 'POST', {});
      void loadWishes(wishFilter.value, wishFilter.value === wishView.filter ? wishView.page : 0);
      // 重置保留配置，同时保留页面中尚未提交的编辑。
      await refreshGuest(resetStatus, 'Play state reset.', false);
    });
    resetDialog.showModal();
  });
  guestList.append(item);
  const count = guestList.childElementCount;
  $('#guest-count').textContent = String(count);
  $('#no-guests').hidden = count !== 0;
}

async function loadAdmin() {
  retry.hidden = true;
  announce(pageStatus, 'Loading administration...');
  try {
    const { settings, guests, serverTime, arcade } = await api('/api/admin');
    if (Number.isFinite(serverTime)) clockOffset = serverTime - Date.now();
    settingsForm.elements.title.value = settings.title;
    settingsForm.elements.subtitle.value = settings.subtitle;
    savedUnlockAt = settings.unlockAt;
    settingsForm.elements.unlockAt.value = toLocalInput(savedUnlockAt);
    savedUnlockInput = settingsForm.elements.unlockAt.value;
    updateUnlockHint();
    fillActivity(settings.content);
    guestList.replaceChildren();
    fillArcade(arcade);
    $('#guest-count').textContent = '0';
    $('#no-guests').hidden = guests.length !== 0;
    guests.forEach(appendGuest);
    content.hidden = false;
    announce(pageStatus, '');
    void loadWishes();
  } catch (error) {
    showError(pageStatus, error);
    if (!leaving) retry.hidden = false;
  }
}
retry.addEventListener('click', loadAdmin);

settingsForm.addEventListener('submit', event => {
  event.preventDefault();
  const status = $('#settings-status');
  const field = settingsForm.elements.unlockAt;
  // 未改动的显示值直接沿用原时间，避免丢失毫秒或误解夏令时重复的本地时刻。
  const inputValue = field.value;
  const date = new Date(inputValue);
  const unchanged = inputValue === savedUnlockInput;
  const iso = unchanged ? savedUnlockAt : Number.isFinite(date.getTime()) ? date.toISOString() : '';
  // 用输入框的无时区毫秒值校验本地日期，拒绝夏令时跳时造成的静默顺延。
  if (!iso || (!unchanged && Date.parse(`${toLocalInput(iso)}Z`) !== field.valueAsNumber)) {
    announce(status, 'Enter a valid local unlock time.', 'error');
    return;
  }
  const title = settingsForm.elements.title.value.trim();
  if (!title) return announce(status, 'Enter a countdown title.', 'error');
  void action(settingsForm.querySelector('button'), status, 'Saving settings...', async () => {
    const saved = await api('/api/admin/settings', 'PUT', { title, subtitle: settingsForm.elements.subtitle.value, unlockAt: iso });
    if (Number.isFinite(saved?.serverTime)) clockOffset = saved.serverTime - Date.now();
    savedUnlockAt = iso;
    savedUnlockInput = inputValue;
    updateUnlockHint();
    announce(status, 'Settings saved.', 'success');
  });
});

$('#clear-activity').addEventListener('click', () => {
  fillActivity();
  announce($('#activity-status'), 'Defaults are loaded in the editor; save to apply them.', 'success');
});
activityForm.addEventListener('submit', event => {
  event.preventDefault();
  const status = $('#activity-status');
  const raw = {};
  for (const [key, { input, field }] of activityInputs) {
    const value = input.value.trim();
    if (value) raw[key] = field.list ? value.split(/\r?\n/) : value;
  }
  let contentValue;
  try { contentValue = normalizeActivityContent(raw); }
  catch (error) { announce(status, error.message, 'error'); return; }
  void action($('#save-activity'), status, 'Saving experience copy...', async () => {
    await api('/api/admin/content', 'PUT', { content: contentValue });
    fillActivity(contentValue);
    announce(status, 'Experience copy saved. Reload a guest page to preview.', 'success');
  });
});

createForm.addEventListener('submit', event => {
  event.preventDefault();
  const status = $('#create-status');
  const fields = new FormData(createForm);
  const username = fields.get('username').trim();
  const name = fields.get('name').trim();
  if (!username || !name) return announce(status, 'Enter a username and display name.', 'error');
  if (!passwordPanel.hidden) {
    announce(status, 'Dismiss the previous password before creating another guest.', 'error');
    return;
  }
  void action(createForm.querySelector('button'), status, 'Creating guest...', async () => {
    const result = await api('/api/admin/guests', 'POST', { username, name, message: fields.get('message') });
    if (typeof result?.password !== 'string' || !result.password) throw new Error('The server did not return a password.');
    passwordValue.textContent = result.password;
    passwordPanel.hidden = false;
    createForm.reset();
    announce(status, 'Guest created.', 'success');
    try {
      const { guests } = await api('/api/admin');
      const listed = new Set([...guestList.querySelectorAll('.guest-username')].map(node => node.textContent));
      guests.filter(guest => !listed.has(guest.username)).forEach(appendGuest);
    } catch {
      if (!leaving) announce(status, 'Guest created, but the list could not be refreshed.');
    }
  });
});

$('#hide-password').addEventListener('click', () => {
  passwordPanel.hidden = true;
  passwordValue.textContent = '';
  createForm.elements.username.focus();
});
$('#copy-password').addEventListener('click', async () => {
  try {
    await navigator.clipboard.writeText(passwordValue.textContent);
    announce($('#create-status'), 'Password copied.', 'success');
  } catch {
    announce($('#create-status'), 'Clipboard unavailable. Select and copy the password manually.', 'error');
  }
});
$('#logout').addEventListener('click', event => {
  void action(event.currentTarget, pageStatus, 'Signing out...', async () => {
    await api('/api/logout', 'POST', {});
    leaving = true;
    location.replace('/login');
  });
});

void loadAdmin();
