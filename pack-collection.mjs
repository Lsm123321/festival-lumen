const STORAGE_KEY = 'lumen-pack-collection-v1';
export const CARD_IDS = ['winter', 'fortune', 'birthday', 'joker', 'jade-seal'];

export function createCollection(storage, options = {}) {
  let saved;
  try { saved = options.initial ?? JSON.parse(storage?.getItem(STORAGE_KEY)); } catch {}
  const owned = [...new Set(Array.isArray(saved?.owned) ? saved.owned.filter(id => CARD_IDS.includes(id)) : [])];
  let selected = owned.at(-1) === saved?.selected ? saved?.selected ?? null : null;
  let blessed = owned.includes('jade-seal') && saved?.blessed === true;
  let revision = Number.isInteger(saved?.revision) ? saved.revision : 0;
  let busy = Promise.resolve();
  const pending = [];
  const persistServer = options.persist ?? (async () => {});
  const save = () => {
    try { storage?.setItem(STORAGE_KEY, JSON.stringify({ owned, selected, blessed, revision })); } catch {}
  };
  const publish = () => {
    busy = busy.catch(() => {}).then(async () => {
      while (pending.length) {
        const snapshot = pending[0];
        await persistServer({ ...snapshot, revision });
        if (pending[0] !== snapshot) continue;
        pending.shift();
        revision++;
        save();
      }
    });
    return busy;
  };
  const changed = () => {
    // 服务端要求每次抽卡之间先保存换包，慢网时也不能合并这两步。
    pending.push({ owned: [...owned], selected, blessed });
    save();
    void publish().catch(() => {});
  };
  return {
    get count() { return owned.length; },
    get complete() { return owned.length === CARD_IDS.length; },
    get selected() { return selected; },
    get blessed() { return blessed; },
    get revision() { return revision; },
    hydrate(progress, serverRevision = 0) {
      if (!progress || !Array.isArray(progress.owned) || !progress.owned.every(id => CARD_IDS.includes(id))) return;
      owned.splice(0, owned.length, ...new Set(progress.owned));
      selected = owned.at(-1) === progress.selected ? progress.selected : null;
      blessed = owned.includes('jade-seal') && progress.blessed === true;
      revision = Number.isInteger(serverRevision) ? serverRevision : revision;
      pending.length = 0;
      save();
    },
    sync() { return publish(); },
    remaining() { return CARD_IDS.filter(id => !owned.includes(id) || id === selected); },
    has(id) { return owned.includes(id); },
    pick(id) {
      if (selected || owned.includes(id) || !CARD_IDS.includes(id)) return false;
      owned.push(id);
      selected = id;
      changed();
      return true;
    },
    nextPack() { selected = null; changed(); },
    bless() { if (owned.includes('jade-seal') && !blessed) { blessed = true; changed(); } },
  };
}
