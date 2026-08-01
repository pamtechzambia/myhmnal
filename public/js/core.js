const DB_NAME = 'myhymal-db';
const DB_VERSION = 2;
const STORE = 'state';
const CHANNEL_NAME = 'myhymal-presenter';
const STORAGE_BROADCAST_KEY = 'myhymal-presenter-state';

let officialLibrary = null;
let pendingOfficialLibrary = null;
let deferredInstallPrompt = null;
let editingHymnId = null;

const state = {
  packs: [],
  selectedPack: 'tonga-english',
  selectedSection: 'main',
  selectedHymn: null,
  slideIndex: 0,
  screenMode: 'normal',
  settings: {
    showEnglish: true,
    fontScale: 1,
  },
  queue: [],
  deletedOfficialIds: [],
};

const channel = 'BroadcastChannel' in window ? new BroadcastChannel(CHANNEL_NAME) : null;
const $ = (id) => document.getElementById(id);

function clone(value) {
  return structuredClone(value);
}

function escapeHtml(value = '') {
  return String(value)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#039;');
}

function normaliseLines(value) {
  return String(value || '')
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean);
}

function openDb() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE);
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

async function dbGet(key) {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const request = db.transaction(STORE).objectStore(STORE).get(key);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

async function dbSet(key, value) {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const transaction = db.transaction(STORE, 'readwrite');
    transaction.objectStore(STORE).put(value, key);
    transaction.oncomplete = () => resolve();
    transaction.onerror = () => reject(transaction.error);
  });
}

async function decodeCompressedLibrary(manifest, cacheBust = false) {
  if (!manifest?.parts?.length || !('DecompressionStream' in window)) return null;
  const suffix = cacheBust ? `?check=${Date.now()}` : '';
  const encodedParts = await Promise.all(manifest.parts.map(async (path) => {
    const response = await fetch(`${path}${suffix}`, { cache: cacheBust ? 'no-store' : 'default' });
    if (!response.ok) throw new Error(`Library part failed: ${path}`);
    return response.text();
  }));
  const encoded = encodedParts.join('');
  const binary = atob(encoded);
  const compressed = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) compressed[index] = binary.charCodeAt(index);
  const stream = new Blob([compressed]).stream().pipeThrough(new DecompressionStream('gzip'));
  const data = JSON.parse(await new Response(stream).text());
  return Array.isArray(data?.packs) ? data : null;
}

function newestLibrary(candidates) {
  return candidates.filter(Boolean).sort((a, b) => {
    const dateA = Date.parse(a.releasedAt || '') || 0;
    const dateB = Date.parse(b.releasedAt || '') || 0;
    return dateB - dateA;
  })[0] || null;
}

async function fetchOfficialLibrary(cacheBust = false) {
  const suffix = cacheBust ? `?check=${Date.now()}` : '';
  const options = { cache: cacheBust ? 'no-store' : 'default' };
  const plainPromise = fetch(`/data/official.json${suffix}`, options)
    .then((response) => response.ok ? response.json() : null)
    .catch(() => null);
  const compressedPromise = fetch(`/data/official.manifest.json${suffix}`, options)
    .then((response) => response.ok ? response.json() : null)
    .then((manifest) => decodeCompressedLibrary(manifest, cacheBust))
    .catch((error) => { console.warn('Compressed official library unavailable.', error); return null; });
  const data = newestLibrary(await Promise.all([plainPromise, compressedPromise]));
  if (!data || !Array.isArray(data.packs)) throw new Error('Invalid official library format.');
  return data;
}

function mergeOfficialIntoLocal(localPacks, incomingLibrary, deletedIds = []) {
  const deleted = new Set(deletedIds);
  const localByPack = new Map((localPacks || []).map((pack) => [pack.id, pack]));
  const merged = [];
  let additions = 0;
  let replacements = 0;
  let protectedEdits = 0;

  for (const officialPack of incomingLibrary.packs || []) {
    const localPack = localByPack.get(officialPack.id);
    if (!localPack) {
      const fresh = clone(officialPack);
      fresh.hymns = fresh.hymns.filter((hymn) => !deleted.has(hymn.id));
      additions += fresh.hymns.length;
      merged.push(fresh);
      continue;
    }

    const localById = new Map((localPack.hymns || []).map((hymn) => [hymn.id, hymn]));
    const officialIds = new Set();
    const hymns = [];

    for (const officialHymn of officialPack.hymns || []) {
      officialIds.add(officialHymn.id);
      if (deleted.has(officialHymn.id)) continue;
      const localHymn = localById.get(officialHymn.id);
      if (!localHymn) {
        hymns.push(clone(officialHymn));
        additions += 1;
      } else if (localHymn.localEdited) {
        hymns.push(localHymn);
        protectedEdits += 1;
      } else {
        hymns.push(clone(officialHymn));
        if (JSON.stringify(localHymn) !== JSON.stringify(officialHymn)) replacements += 1;
      }
    }

    for (const localHymn of localPack.hymns || []) {
      if (!officialIds.has(localHymn.id) && !deleted.has(localHymn.id)) hymns.push(localHymn);
    }

    merged.push({
      ...clone(officialPack),
      hymns,
    });
    localByPack.delete(officialPack.id);
  }

  for (const localOnlyPack of localByPack.values()) merged.push(localOnlyPack);
  return { packs: merged, additions, replacements, protectedEdits };
}

function currentPack() {
  return state.packs.find((pack) => pack.id === state.selectedPack) || state.packs[0] || null;
}

function currentHymn() {
  return currentPack()?.hymns.find((hymn) => hymn.id === state.selectedHymn) || null;
}

function findQueueHymn(item) {
  const pack = state.packs.find((candidate) => candidate.id === item.packId);
  const hymn = pack?.hymns.find((candidate) => candidate.id === item.hymnId);
  return { pack, hymn };
}

async function saveState() {
  await dbSet('library', {
    packs: state.packs,
    selectedPack: state.selectedPack,
    selectedSection: state.selectedSection,
    selectedHymn: state.selectedHymn,
    slideIndex: state.slideIndex,
    settings: state.settings,
    queue: state.queue,
    deletedOfficialIds: state.deletedOfficialIds,
    release: officialLibrary?.release || null,
    savedAt: new Date().toISOString(),
  });
}

async function boot() {
  officialLibrary = await fetchOfficialLibrary();
  const saved = await dbGet('library');

  const deletedIds = Array.isArray(saved?.deletedOfficialIds) ? saved.deletedOfficialIds : [];
  const merged = mergeOfficialIntoLocal(saved?.packs || [], officialLibrary, deletedIds);
  state.packs = merged.packs;
  state.deletedOfficialIds = deletedIds;
  state.selectedPack = saved?.selectedPack || state.selectedPack;
  state.selectedSection = saved?.selectedSection || state.selectedSection;
  state.selectedHymn = saved?.selectedHymn || null;
  state.slideIndex = Number.isInteger(saved?.slideIndex) ? saved.slideIndex : 0;
  state.settings = {
    showEnglish: saved?.settings?.showEnglish !== false,
    fontScale: Math.min(1.35, Math.max(0.75, Number(saved?.settings?.fontScale) || 1)),
  };
  state.queue = Array.isArray(saved?.queue) ? saved.queue : [];

  if (!state.packs.some((pack) => pack.id === state.selectedPack)) {
    state.selectedPack = state.packs[0]?.id || '';
  }
  const selected = currentHymn();
  if (!selected || selected.archived) {
    state.selectedHymn = null;
    state.slideIndex = 0;
  }

  bindEvents();
  renderAll();
  await saveState();

  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('/sw.js').catch(console.error);
  }
}
