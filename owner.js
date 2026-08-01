let library = null;
let selectedPackId = '';
let selectedHymnId = null;
let draftHymn = null;
let toastTimer = null;
let eventsBound = false;
let sessionExpiresAt = null;

const OWNER_MOBILE_BREAKPOINT = 900;
const $ = (id) => document.getElementById(id);
const clone = (value) => structuredClone(value);

function escapeHtml(value = '') {
  return String(value).replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;').replaceAll("'", '&#039;');
}
function slugify(value = '') {
  return String(value).trim().toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
}
function lines(value) { return String(value || '').split('\n').map((line) => line.trim()).filter(Boolean); }
function showToast(message, type = 'success') {
  const toast = $('ownerToast');
  toast.textContent = message;
  toast.classList.toggle('error', type === 'error');
  toast.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toast.classList.remove('show'), 3600);
}
function currentPack() { return library?.packs?.find((pack) => pack.id === selectedPackId) || library?.packs?.[0] || null; }
function storedHymn() { return currentPack()?.hymns?.find((hymn) => hymn.id === selectedHymnId) || null; }
function nextNumber(pack, section) {
  return Math.max(0, ...(pack?.hymns || []).filter((hymn) => (hymn.section || 'main') === section).map((hymn) => Number(hymn.number) || 0)) + 1;
}
function emptySlide(type = 'verse', position = 1) { return { type, label: type === 'refrain' ? 'Refrain' : `Verse ${position}`, primary: [], secondary: [] }; }
function emptyHymn(pack, section = 'main') {
  return { id: `${pack.id}-local-${crypto.randomUUID()}`, number: nextNumber(pack, section), section, status: 'published', primaryTitle: '', secondaryTitle: '', tune: '', references: [], slides: [emptySlide('verse', 1)] };
}
function isMobileOwner() { return window.matchMedia(`(max-width: ${OWNER_MOBILE_BREAKPOINT}px)`).matches; }

function setOwnerView(view, persist = true) {
  const resolved = view === 'editor' ? 'editor' : 'library';
  document.body.dataset.ownerView = resolved;
  document.querySelectorAll('.owner-mobile-button').forEach((button) => {
    const active = button.dataset.ownerView === resolved;
    button.classList.toggle('active', active);
    button.setAttribute('aria-pressed', String(active));
  });
  if (persist) {
    try { sessionStorage.setItem('myhymal-owner-view', resolved); } catch {}
  }
  if (isMobileOwner()) window.scrollTo({ top: 0, behavior: 'smooth' });
}

function sessionTimeLabel(expiresAt) {
  if (!expiresAt) return 'Secure session';
  const date = new Date(expiresAt);
  if (Number.isNaN(date.getTime())) return 'Secure session';
  return `Signed in · until ${date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`;
}

function updateSessionBadge() {
  const badge = $('ownerSessionBadge');
  if (badge) badge.textContent = sessionTimeLabel(sessionExpiresAt);
}

function showLogin(message = '') {
  $('ownerApp').hidden = true;
  $('ownerLogin').hidden = false;
  $('ownerPassword').value = '';
  const status = $('ownerLoginStatus');
  status.textContent = message;
  status.classList.toggle('error', Boolean(message));
  setTimeout(() => $('ownerPassword').focus(), 40);
}

function showOwnerApp() {
  $('ownerLogin').hidden = true;
  $('ownerApp').hidden = false;
  updateSessionBadge();
}

async function readSession() {
  const response = await fetch('/api/admin/session', {
    method: 'GET',
    credentials: 'same-origin',
    cache: 'no-store',
  });
  const result = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(result.error || 'Owner login is unavailable.');
  return result;
}

async function loginOwner(event) {
  event.preventDefault();
  const password = $('ownerPassword').value;
  const button = $('ownerLoginBtn');
  const status = $('ownerLoginStatus');
  if (!password) return;

  button.disabled = true;
  button.textContent = 'Signing in…';
  status.textContent = 'Checking owner credentials…';
  status.classList.remove('error');

  try {
    const response = await fetch('/api/admin/session', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ password }),
    });
    const result = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(result.error || 'Owner login failed.');

    sessionExpiresAt = result.expiresAt || null;
    showOwnerApp();
    bindEvents();
    if (!library) await loadLibrary();
    showToast('Owner login successful.');
  } catch (error) {
    status.textContent = error.message;
    status.classList.add('error');
    $('ownerPassword').select();
  } finally {
    button.disabled = false;
    button.textContent = 'Sign in';
  }
}

async function logoutOwner() {
  const button = $('ownerLogoutBtn');
  button.disabled = true;
  try {
    await fetch('/api/admin/session', {
      method: 'DELETE',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
    });
  } catch (error) {
    console.warn('Owner logout request failed.', error);
  } finally {
    sessionExpiresAt = null;
    button.disabled = false;
    showLogin('You have signed out.');
  }
}

function bindAuthentication() {
  $('ownerLoginForm').addEventListener('submit', loginOwner);
  $('toggleOwnerPassword').addEventListener('click', () => {
    const input = $('ownerPassword');
    const reveal = input.type === 'password';
    input.type = reveal ? 'text' : 'password';
    $('toggleOwnerPassword').textContent = reveal ? 'Hide' : 'Show';
    $('toggleOwnerPassword').setAttribute('aria-label', reveal ? 'Hide owner password' : 'Show owner password');
  });
  $('ownerLogoutBtn').addEventListener('click', logoutOwner);
}

async function decodeCompressedLibrary(manifest) {
  if (!manifest?.parts?.length || !('DecompressionStream' in window)) return null;
  const encoded = (await Promise.all(manifest.parts.map(async (path) => {
    const response = await fetch(`${path}?owner=${Date.now()}`, { cache: 'no-store' });
    if (!response.ok) throw new Error(`Could not load ${path}.`);
    return response.text();
  }))).join('');
  const binary = atob(encoded);
  const compressed = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) compressed[index] = binary.charCodeAt(index);
  const stream = new Blob([compressed]).stream().pipeThrough(new DecompressionStream('gzip'));
  return JSON.parse(await new Response(stream).text());
}

async function loadLibrary() {
  $('ownerSummary').textContent = 'Loading complete library…';
  const stamp = Date.now();
  const plainPromise = fetch(`/data/official.json?owner=${stamp}`, { cache: 'no-store' })
    .then((response) => response.ok ? response.json() : null)
    .catch(() => null);
  const compressedPromise = fetch(`/data/official.manifest.json?owner=${stamp}`, { cache: 'no-store' })
    .then((response) => response.ok ? response.json() : null)
    .then(decodeCompressedLibrary)
    .catch(() => null);
  const candidates = (await Promise.all([plainPromise, compressedPromise])).filter((item) => Array.isArray(item?.packs));
  library = candidates.sort((a, b) => (Date.parse(b.releasedAt || '') || 0) - (Date.parse(a.releasedAt || '') || 0))[0];
  if (!library) throw new Error('The official library is invalid or unavailable.');
  selectedPackId = library.packs[0]?.id || '';
  $('releaseName').value = library.release || '';
  renderAll();
}

function bindEvents() {
  if (eventsBound) return;
  eventsBound = true;

  $('ownerLanguageSelect').onchange = (event) => {
    selectedPackId = event.target.value;
    selectedHymnId = null;
    draftHymn = null;
    renderAll();
  };
  $('ownerSearch').oninput = renderHymnList;
  $('ownerSectionFilter').onchange = renderHymnList;
  $('addHymnBtn').onclick = addHymn;
  $('savePackBtn').onclick = savePackDetails;
  $('addLanguageBtn').onclick = () => $('languageDialog').showModal();
  $('confirmLanguageBtn').onclick = addLanguagePack;
  $('addVerseOwnerBtn').onclick = () => addSlide('verse');
  $('addRefrainOwnerBtn').onclick = () => addSlide('refrain');
  $('saveHymnDraftBtn').onclick = () => saveDraft(false);
  $('archiveBtn').onclick = archiveHymn;
  $('deleteBtn').onclick = deleteHymn;
  $('duplicateBtn').onclick = openDuplicateDialog;
  $('confirmDuplicateBtn').onclick = duplicateHymn;
  $('previewSlideSelect').onchange = renderPreview;
  $('exportOfficialBtn').onclick = exportLibrary;
  $('importOfficialInput').onchange = importLibrary;
  $('publishBtn').onclick = publishLibrary;
  $('slidesEditor').onclick = handleSlideAction;
  $('slidesEditor').oninput = handleSlideInput;
  $('slidesEditor').onchange = handleSlideInput;
  $('ownerMobileNav').onclick = (event) => {
    const button = event.target.closest('.owner-mobile-button');
    if (button) setOwnerView(button.dataset.ownerView);
  };
  $('ownerEmptyLibraryBtn').onclick = () => setOwnerView('library');

  let rememberedView = 'library';
  try { rememberedView = sessionStorage.getItem('myhymal-owner-view') || 'library'; } catch {}
  setOwnerView(rememberedView, false);

  window.addEventListener('resize', () => {
    if (!isMobileOwner()) document.body.dataset.ownerView = 'editor';
  });
}

function renderAll() {
  renderPackOptions();
  renderPackDetails();
  renderSummary();
  renderHymnList();
  renderEditor();
}
function renderSummary() {
  const total = library.packs.reduce((sum, pack) => sum + pack.hymns.length, 0);
  const pack = currentPack();
  const main = pack?.hymns.filter((hymn) => (hymn.section || 'main') === 'main').length || 0;
  const chorus = pack?.hymns.filter((hymn) => hymn.section === 'chorus').length || 0;
  $('ownerSummary').textContent = `${total.toLocaleString()} songs · release ${library.release || 'draft'}`;
  $('ownerPackCounts').innerHTML = `<strong>${main}</strong> main <span>·</span> <strong>${chorus}</strong> choruses`;
}
function renderPackOptions() {
  $('ownerLanguageSelect').innerHTML = library.packs.map((pack) => `<option value="${escapeHtml(pack.id)}">${escapeHtml(pack.name)}</option>`).join('');
  $('ownerLanguageSelect').value = selectedPackId;
}
function renderPackDetails() {
  const pack = currentPack();
  $('packName').value = pack?.name || '';
  $('primaryLanguage').value = pack?.primaryLanguage || '';
  $('secondaryLanguage').value = pack?.secondaryLanguage || 'English';
}
function renderHymnList() {
  const pack = currentPack();
  const query = $('ownerSearch').value.trim().toLowerCase();
  const section = $('ownerSectionFilter').value;
  const hymns = (pack?.hymns || [])
    .filter((hymn) => section === 'all' || (hymn.section || 'main') === section)
    .filter((hymn) => {
      const text = `${hymn.number} ${hymn.primaryTitle || ''} ${hymn.secondaryTitle || ''}`.toLowerCase();
      return !query || text.includes(query);
    })
    .sort((a, b) => (a.section || 'main').localeCompare(b.section || 'main') || Number(a.number) - Number(b.number));

  $('ownerHymnList').innerHTML = hymns.length
    ? hymns.map((hymn) => `<button class="hymn-item ${hymn.id === selectedHymnId ? 'active' : ''}" data-hymn-id="${escapeHtml(hymn.id)}" type="button"><span class="hymn-number">${escapeHtml(hymn.number)}</span><span class="hymn-title"><strong>${escapeHtml(hymn.primaryTitle || 'Untitled')}</strong><small>${hymn.section === 'chorus' ? 'Chorus · ' : ''}${escapeHtml(hymn.secondaryTitle || hymn.status || '')}</small></span></button>`).join('')
    : '<p class="helper">No songs match this filter.</p>';
  $('ownerHymnList').querySelectorAll('[data-hymn-id]').forEach((button) => {
    button.onclick = () => selectHymn(button.dataset.hymnId);
  });
}
function selectHymn(id) {
  selectedHymnId = id;
  draftHymn = clone(storedHymn());
  renderHymnList();
  renderEditor();
  if (isMobileOwner()) setOwnerView('editor');
}
function addHymn() {
  const pack = currentPack();
  const section = $('ownerSectionFilter').value === 'chorus' ? 'chorus' : 'main';
  draftHymn = emptyHymn(pack, section);
  selectedHymnId = draftHymn.id;
  renderEditor();
  if (isMobileOwner()) setOwnerView('editor');
  setTimeout(() => $('primaryTitle').focus(), 50);
}

function renderEditor() {
  const active = Boolean(draftHymn);
  $('ownerEmpty').hidden = active;
  $('ownerForm').hidden = !active;
  if (!active) return;

  $('editorHeading').textContent = draftHymn.primaryTitle || `${draftHymn.section === 'chorus' ? 'Chorus' : 'Hymn'} ${draftHymn.number}`;
  $('hymnNumber').value = draftHymn.number || '';
  $('hymnSection').value = draftHymn.section || 'main';
  $('hymnStatus').value = draftHymn.status || 'published';
  $('hymnId').value = draftHymn.id || '';
  $('primaryTitle').value = draftHymn.primaryTitle || '';
  $('secondaryTitle').value = draftHymn.secondaryTitle || '';
  $('hymnTune').value = draftHymn.tune || '';
  $('hymnReferences').value = (draftHymn.references || []).join('; ');
  bindHeaderInputs();
  renderSlides();
  renderPreviewOptions();
  renderPreview();
}
function bindHeaderInputs() {
  const fields = {
    hymnNumber: ['number', (value) => Number(value)],
    hymnSection: ['section', String],
    hymnStatus: ['status', String],
    primaryTitle: ['primaryTitle', String],
    secondaryTitle: ['secondaryTitle', String],
    hymnTune: ['tune', String],
    hymnReferences: ['references', (value) => value.split(';').map((item) => item.trim()).filter(Boolean)],
  };
  for (const [id, [key, transform]] of Object.entries(fields)) {
    $(id).oninput = () => {
      draftHymn[key] = transform($(id).value);
      $('editorHeading').textContent = draftHymn.primaryTitle || `${draftHymn.section === 'chorus' ? 'Chorus' : 'Hymn'} ${draftHymn.number}`;
      renderPreview();
    };
  }
}
function renderSlides() {
  $('slidesEditor').innerHTML = (draftHymn.slides || []).map((slide, index) => `
    <article class="slide-editor admin-slide-card" data-index="${index}">
      <div class="slide-editor-head admin-slide-header">
        <div class="slide-type-fields">
          <select class="slide-type">
            <option value="verse" ${slide.type === 'verse' ? 'selected' : ''}>Verse</option>
            <option value="refrain" ${slide.type === 'refrain' ? 'selected' : ''}>Refrain</option>
            <option value="chorus" ${slide.type === 'chorus' ? 'selected' : ''}>Chorus</option>
            <option value="bridge" ${slide.type === 'bridge' ? 'selected' : ''}>Bridge</option>
          </select>
          <input class="slide-label" value="${escapeHtml(slide.label || '')}" />
        </div>
        <div class="slide-actions">
          <button class="ghost compact" data-action="up" type="button" aria-label="Move slide up">↑</button>
          <button class="ghost compact" data-action="down" type="button" aria-label="Move slide down">↓</button>
          <button class="danger-button compact" data-action="delete" type="button" aria-label="Delete slide">×</button>
        </div>
      </div>
      <div class="slide-text-grid">
        <label>Primary-language lines<textarea class="slide-primary" rows="5">${escapeHtml((slide.primary || []).join('\n'))}</textarea></label>
        <label>English lines<textarea class="slide-secondary" rows="5">${escapeHtml((slide.secondary || []).join('\n'))}</textarea></label>
      </div>
    </article>`).join('');
}
function syncSlidesFromDom() {
  draftHymn.slides = [...$('slidesEditor').querySelectorAll('.admin-slide-card')].map((card) => ({
    type: card.querySelector('.slide-type').value,
    label: card.querySelector('.slide-label').value.trim(),
    primary: lines(card.querySelector('.slide-primary').value),
    secondary: lines(card.querySelector('.slide-secondary').value),
  }));
}
function handleSlideInput() { syncSlidesFromDom(); renderPreviewOptions(); renderPreview(); }
function handleSlideAction(event) {
  const action = event.target.closest('[data-action]')?.dataset.action;
  const card = event.target.closest('.admin-slide-card');
  if (!action || !card) return;
  syncSlidesFromDom();
  const index = Number(card.dataset.index);
  if (action === 'delete') draftHymn.slides.splice(index, 1);
  if (action === 'up' && index > 0) [draftHymn.slides[index - 1], draftHymn.slides[index]] = [draftHymn.slides[index], draftHymn.slides[index - 1]];
  if (action === 'down' && index < draftHymn.slides.length - 1) [draftHymn.slides[index + 1], draftHymn.slides[index]] = [draftHymn.slides[index], draftHymn.slides[index + 1]];
  renderSlides();
  renderPreviewOptions();
  renderPreview();
}
function addSlide(type) {
  syncSlidesFromDom();
  const count = draftHymn.slides.filter((slide) => slide.type === 'verse').length;
  draftHymn.slides.push(emptySlide(type, count + 1));
  renderSlides();
  renderPreviewOptions();
  $('previewSlideSelect').value = String(draftHymn.slides.length - 1);
  renderPreview();
}
function renderPreviewOptions() {
  $('previewSlideSelect').innerHTML = (draftHymn?.slides || []).map((slide, index) => `<option value="${index}">${index + 1}. ${escapeHtml(slide.label || slide.type || 'Slide')}</option>`).join('');
}
function renderPreview() {
  if (!draftHymn) return;
  const slide = draftHymn.slides?.[Number($('previewSlideSelect').value || 0)];
  if (!slide) {
    $('ownerPreview').innerHTML = '<div class="stage-empty">Add a slide to preview.</div>';
    return;
  }
  $('ownerPreview').innerHTML = `<div class="stage-content"><div class="stage-heading"><span class="stage-number">${escapeHtml(draftHymn.number)}</span><div><h2 class="stage-title">${escapeHtml(draftHymn.primaryTitle || 'Untitled')}</h2><p class="stage-subtitle">${escapeHtml(draftHymn.secondaryTitle || '')}</p></div><span class="stage-label">${escapeHtml(slide.label || '')}</span></div><div class="lyrics-block"><p class="primary-lyrics">${escapeHtml((slide.primary || []).join('\n'))}</p>${slide.secondary?.length ? `<p class="english-lyrics">${escapeHtml(slide.secondary.join('\n'))}</p>` : ''}</div><div class="stage-footer"><span>${escapeHtml(currentPack()?.name || '')}</span><span>${escapeHtml((draftHymn.references || []).join(' · ') || draftHymn.tune || '')}</span></div></div>`;
}

function validateDraft() {
  syncSlidesFromDom();
  if (!draftHymn.primaryTitle?.trim()) return 'Enter the primary title.';
  if (!Number.isInteger(Number(draftHymn.number)) || Number(draftHymn.number) < 1) return 'Enter a valid number.';
  if (!draftHymn.slides.length || draftHymn.slides.some((slide) => !(slide.primary.length || slide.secondary.length))) return 'Every song needs non-empty presentation slides.';
  const duplicate = currentPack().hymns.find((hymn) => hymn.id !== draftHymn.id && (hymn.section || 'main') === (draftHymn.section || 'main') && Number(hymn.number) === Number(draftHymn.number));
  if (duplicate) return `${draftHymn.section === 'chorus' ? 'Chorus' : 'Hymn'} number ${draftHymn.number} already exists.`;
  return null;
}
function saveDraft(quiet = false) {
  const error = validateDraft();
  if (error) { showToast(error, 'error'); return false; }
  draftHymn.number = Number(draftHymn.number);
  draftHymn.updatedAt = new Date().toISOString();
  const pack = currentPack();
  const index = pack.hymns.findIndex((hymn) => hymn.id === draftHymn.id);
  if (index >= 0) pack.hymns[index] = clone(draftHymn); else pack.hymns.push(clone(draftHymn));
  selectedHymnId = draftHymn.id;
  renderSummary();
  renderHymnList();
  $('draftStatus').textContent = `Draft saved ${new Date().toLocaleTimeString()}`;
  if (!quiet) showToast('Song saved to the release draft.');
  return true;
}
function savePackDetails() {
  const pack = currentPack();
  if (!$('packName').value.trim() || !$('primaryLanguage').value.trim()) return showToast('Display name and primary language are required.', 'error');
  pack.name = $('packName').value.trim();
  pack.primaryLanguage = $('primaryLanguage').value.trim();
  pack.secondaryLanguage = $('secondaryLanguage').value.trim() || 'English';
  renderAll();
  showToast('Language pack details saved.');
}
function addLanguagePack() {
  const id = slugify($('newPackId').value || $('newPackName').value);
  const name = $('newPackName').value.trim();
  const primary = $('newPrimaryLanguage').value.trim();
  if (!id || !name || !primary) return showToast('Pack ID, display name and primary language are required.', 'error');
  if (library.packs.some((pack) => pack.id === id)) return showToast('That pack ID already exists.', 'error');
  library.packs.push({ id, name, primaryLanguage: primary, secondaryLanguage: 'English', version: 1, hymns: [] });
  selectedPackId = id;
  selectedHymnId = null;
  draftHymn = null;
  $('languageDialog').close();
  renderAll();
  showToast('Language pack created.');
}
function archiveHymn() {
  if (!draftHymn) return;
  draftHymn.status = draftHymn.status === 'archived' ? 'published' : 'archived';
  $('hymnStatus').value = draftHymn.status;
  saveDraft(true);
  showToast(draftHymn.status === 'archived' ? 'Song archived.' : 'Song restored.');
}
function deleteHymn() {
  if (!draftHymn || !confirm(`Delete ${draftHymn.number}. ${draftHymn.primaryTitle}?`)) return;
  const pack = currentPack();
  pack.hymns = pack.hymns.filter((hymn) => hymn.id !== draftHymn.id);
  selectedHymnId = null;
  draftHymn = null;
  renderAll();
  if (isMobileOwner()) setOwnerView('library');
  showToast('Song deleted from the release draft.');
}
function openDuplicateDialog() {
  if (!draftHymn) return;
  $('duplicateTarget').innerHTML = library.packs.map((pack) => `<option value="${escapeHtml(pack.id)}">${escapeHtml(pack.name)}</option>`).join('');
  $('duplicateDialog').showModal();
}
function duplicateHymn() {
  if (!draftHymn) return;
  const target = library.packs.find((pack) => pack.id === $('duplicateTarget').value);
  if (!target) return;
  const copy = clone(draftHymn);
  copy.id = `${target.id}-local-${crypto.randomUUID()}`;
  copy.number = nextNumber(target, copy.section || 'main');
  copy.primaryTitle = `${copy.primaryTitle} (Copy)`;
  copy.updatedAt = new Date().toISOString();
  target.hymns.push(copy);
  selectedPackId = target.id;
  selectedHymnId = copy.id;
  draftHymn = clone(copy);
  $('duplicateDialog').close();
  renderAll();
  if (isMobileOwner()) setOwnerView('editor');
  showToast('Song duplicated to the target language pack.');
}
function exportLibrary() {
  const blob = new Blob([JSON.stringify(library, null, 2)], { type: 'application/json' });
  const anchor = document.createElement('a');
  anchor.href = URL.createObjectURL(blob);
  anchor.download = `myhymnal-official-${library.release || 'draft'}.json`;
  anchor.click();
  setTimeout(() => URL.revokeObjectURL(anchor.href), 1000);
}
async function importLibrary(event) {
  const file = event.target.files?.[0];
  event.target.value = '';
  if (!file) return;
  try {
    const data = JSON.parse(await file.text());
    if (!Array.isArray(data.packs)) throw new Error();
    library = data;
    selectedPackId = data.packs[0]?.id || '';
    selectedHymnId = null;
    draftHymn = null;
    $('releaseName').value = data.release || '';
    renderAll();
    showToast('Official library imported into the release draft.');
  } catch {
    showToast('Invalid official library JSON.', 'error');
  }
}
async function publishLibrary() {
  if (draftHymn && !saveDraft(true)) return;
  library.release = $('releaseName').value.trim() || library.release || new Date().toISOString().slice(0, 10);

  const button = $('publishBtn');
  button.disabled = true;
  button.textContent = 'Publishing…';
  try {
    const response = await fetch('/api/admin/publish', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(library),
    });
    const result = await response.json().catch(() => ({}));
    if (response.status === 401) {
      showLogin('Your secure owner session expired. Sign in again.');
      throw new Error(result.error || 'Your owner session expired.');
    }
    if (!response.ok) throw new Error(result.error || `Publishing failed (${response.status}).`);

    library.release = result.release || library.release;
    library.releasedAt = result.releasedAt || new Date().toISOString();
    renderSummary();
    showToast(`Release ${result.release} published with ${result.songCount.toLocaleString()} songs. Vercel will redeploy automatically.`);
  } catch (error) {
    showToast(error.message, 'error');
  } finally {
    button.disabled = false;
    button.textContent = 'Publish update';
  }
}

async function bootOwner() {
  bindAuthentication();
  try {
    const session = await readSession();
    if (!session.authenticated) {
      showLogin();
      return;
    }
    sessionExpiresAt = session.expiresAt || null;
    showOwnerApp();
    bindEvents();
    await loadLibrary();
  } catch (error) {
    console.error(error);
    showLogin(error.message);
  }
}

bootOwner();
