function openLocalAdmin(hymnId = null) {
  editingHymnId = hymnId;
  fillAdminForm(hymnId);
  $('adminDialog').showModal();
}

function nextNumber(pack, section) {
  return Math.max(0, ...(pack?.hymns || []).filter((hymn) => hymn.section === section).map((hymn) => Number(hymn.number) || 0)) + 1;
}

function fillAdminForm(hymnId) {
  const pack = currentPack();
  const hymn = pack?.hymns.find((item) => item.id === hymnId) || null;
  $('adminLanguage').value = pack?.id || '';
  $('adminSection').value = hymn?.section || state.selectedSection;
  $('adminNumber').value = hymn?.number || nextNumber(pack, state.selectedSection);
  $('adminTune').value = hymn?.tune || '';
  $('adminPrimaryTitle').value = hymn?.primaryTitle || '';
  $('adminEnglishTitle').value = hymn?.secondaryTitle || '';
  $('adminReferences').value = (hymn?.references || []).join('; ');
  $('archiveHymnBtn').textContent = hymn?.archived ? 'Unarchive' : 'Archive';
  $('duplicateHymnBtn').disabled = !hymn;
  $('archiveHymnBtn').disabled = !hymn;
  $('deleteHymnBtn').disabled = !hymn;
  renderAdminSlides(hymn?.slides?.length ? hymn.slides : [{ type: 'verse', label: 'Verse 1', primary: [], secondary: [] }]);
}

function renderAdminSlides(slides) {
  $('adminSlides').innerHTML = slides.map((slide, index) => `
    <article class="admin-slide-card" data-index="${index}">
      <div class="admin-slide-header">
        <div class="slide-type-fields">
          <select class="slide-type" aria-label="Slide type">
            <option value="verse" ${slide.type === 'verse' ? 'selected' : ''}>Verse</option>
            <option value="refrain" ${slide.type === 'refrain' ? 'selected' : ''}>Refrain / chorus</option>
          </select>
          <input class="slide-label" value="${escapeHtml(slide.label || `Slide ${index + 1}`)}" aria-label="Slide label" />
        </div>
        <div class="slide-card-actions">
          <button class="ghost compact" type="button" data-action="up" title="Move up">↑</button>
          <button class="ghost compact" type="button" data-action="down" title="Move down">↓</button>
          <button class="danger-button compact" type="button" data-action="delete" title="Delete slide">×</button>
        </div>
      </div>
      <div class="slide-text-grid">
        <label>Primary-language lines<textarea class="slide-primary" rows="5">${escapeHtml((slide.primary || []).join('\n'))}</textarea></label>
        <label>English lines<textarea class="slide-secondary" rows="5">${escapeHtml((slide.secondary || []).join('\n'))}</textarea></label>
      </div>
    </article>`).join('');
}

function collectAdminSlides() {
  return [...$('adminSlides').querySelectorAll('.admin-slide-card')].map((card, index) => {
    const type = card.querySelector('.slide-type').value;
    let label = card.querySelector('.slide-label').value.trim();
    if (!label) label = type === 'refrain' ? 'Refrain' : `Verse ${index + 1}`;
    return {
      type,
      label,
      primary: normaliseLines(card.querySelector('.slide-primary').value),
      secondary: normaliseLines(card.querySelector('.slide-secondary').value),
    };
  }).filter((slide) => slide.primary.length || slide.secondary.length);
}

function addAdminSlide(type) {
  const slides = collectAdminSlides();
  const verseCount = slides.filter((slide) => slide.type === 'verse').length;
  slides.push({
    type,
    label: type === 'refrain' ? 'Refrain' : `Verse ${verseCount + 1}`,
    primary: [],
    secondary: [],
  });
  renderAdminSlides(slides);
  $('adminSlides').lastElementChild?.scrollIntoView({ behavior: 'smooth', block: 'center' });
}

function handleAdminSlideAction(event) {
  const action = event.target.closest('[data-action]')?.dataset.action;
  const card = event.target.closest('.admin-slide-card');
  if (!action || !card) return;
  const slides = collectAdminSlides();
  const index = Number(card.dataset.index);
  if (action === 'delete') slides.splice(index, 1);
  if (action === 'up' && index > 0) [slides[index - 1], slides[index]] = [slides[index], slides[index - 1]];
  if (action === 'down' && index < slides.length - 1) [slides[index + 1], slides[index]] = [slides[index], slides[index + 1]];
  renderAdminSlides(slides.length ? slides : [{ type: 'verse', label: 'Verse 1', primary: [], secondary: [] }]);
}

function validateAdminData(pack, hymn, section, number, primaryTitle, slides) {
  if (!pack) return 'Select a language pack.';
  if (!Number.isInteger(number) || number < 1) return 'Enter a valid hymn number.';
  if (!primaryTitle) return 'Enter the primary-language title.';
  if (!slides.length) return 'Add at least one non-empty verse or refrain.';
  const duplicate = pack.hymns.find((item) => item.id !== hymn?.id && item.section === section && Number(item.number) === number);
  if (duplicate) return `${section === 'chorus' ? 'Chorus' : 'Hymn'} number ${number} already exists in this language pack.`;
  return null;
}

async function saveAdminHymn() {
  const pack = state.packs.find((item) => item.id === $('adminLanguage').value);
  const section = $('adminSection').value === 'chorus' ? 'chorus' : 'main';
  const number = Number($('adminNumber').value);
  const primaryTitle = $('adminPrimaryTitle').value.trim();
  const slides = collectAdminSlides();
  let hymn = pack?.hymns.find((item) => item.id === editingHymnId) || null;
  const error = validateAdminData(pack, hymn, section, number, primaryTitle, slides);
  if (error) return alert(error);

  if (!hymn) {
    hymn = {
      id: `${pack.id}-local-${crypto.randomUUID()}`,
      section,
      number,
    };
    pack.hymns.push(hymn);
    editingHymnId = hymn.id;
  }

  Object.assign(hymn, {
    section,
    number,
    primaryTitle,
    secondaryTitle: $('adminEnglishTitle').value.trim(),
    tune: $('adminTune').value.trim(),
    references: $('adminReferences').value.split(';').map((item) => item.trim()).filter(Boolean),
    slides,
    localEdited: true,
    localUpdatedAt: new Date().toISOString(),
    archived: false,
  });

  state.selectedPack = pack.id;
  state.selectedSection = section;
  state.selectedHymn = hymn.id;
  state.slideIndex = 0;
  await saveState();
  renderAll();
  broadcastState();
  $('adminDialog').close();
}

async function duplicateAdminHymn() {
  const pack = state.packs.find((item) => item.id === $('adminLanguage').value);
  const hymn = pack?.hymns.find((item) => item.id === editingHymnId);
  if (!pack || !hymn) return;
  const copy = clone(hymn);
  copy.id = `${pack.id}-local-${crypto.randomUUID()}`;
  copy.number = nextNumber(pack, copy.section);
  copy.primaryTitle = `${copy.primaryTitle} (Copy)`;
  copy.localEdited = true;
  copy.localUpdatedAt = new Date().toISOString();
  delete copy.archived;
  pack.hymns.push(copy);
  state.selectedHymn = copy.id;
  state.selectedSection = copy.section;
  await saveState();
  renderAll();
  editingHymnId = copy.id;
  fillAdminForm(copy.id);
}

async function archiveAdminHymn() {
  const pack = state.packs.find((item) => item.id === $('adminLanguage').value);
  const hymn = pack?.hymns.find((item) => item.id === editingHymnId);
  if (!hymn) return;
  hymn.archived = !hymn.archived;
  hymn.localEdited = true;
  hymn.localUpdatedAt = new Date().toISOString();
  if (hymn.archived && state.selectedHymn === hymn.id) state.selectedHymn = null;
  await saveState();
  renderAll();
  $('archiveHymnBtn').textContent = hymn.archived ? 'Unarchive' : 'Archive';
}

function officialHymnById(id) {
  for (const pack of officialLibrary?.packs || []) {
    const hymn = pack.hymns.find((item) => item.id === id);
    if (hymn) return { pack, hymn };
  }
  return null;
}

async function deleteAdminHymn() {
  const pack = state.packs.find((item) => item.id === $('adminLanguage').value);
  const index = pack?.hymns.findIndex((item) => item.id === editingHymnId) ?? -1;
  if (!pack || index < 0) return;
  const hymn = pack.hymns[index];
  if (!confirm(`Delete ${hymn.number}. ${hymn.primaryTitle} from this device?`)) return;
  if (officialHymnById(hymn.id) && !state.deletedOfficialIds.includes(hymn.id)) state.deletedOfficialIds.push(hymn.id);
  pack.hymns.splice(index, 1);
  state.queue = state.queue.filter((item) => item.hymnId !== hymn.id);
  if (state.selectedHymn === hymn.id) state.selectedHymn = null;
  editingHymnId = null;
  await saveState();
  renderAll();
  $('adminDialog').close();
  broadcastState();
}

function downloadJson(filename, value) {
  const blob = new Blob([JSON.stringify(value, null, 2)], { type: 'application/json' });
  const anchor = document.createElement('a');
  anchor.href = URL.createObjectURL(blob);
  anchor.download = filename;
  anchor.click();
  setTimeout(() => URL.revokeObjectURL(anchor.href), 1000);
}

function exportLibrary() {
  downloadJson(`myhymal-backup-${new Date().toISOString().slice(0, 10)}.json`, {
    format: 'myhymal-library',
    schemaVersion: 2,
    exportedAt: new Date().toISOString(),
    packs: state.packs,
    settings: state.settings,
    queue: state.queue,
    deletedOfficialIds: state.deletedOfficialIds,
  });
}

async function importLibrary(event) {
  const file = event.target.files?.[0];
  event.target.value = '';
  if (!file) return;
  try {
    const data = JSON.parse(await file.text());
    if (!Array.isArray(data.packs)) throw new Error('Missing packs array.');
    state.packs = data.packs;
    state.settings = data.settings || state.settings;
    state.queue = Array.isArray(data.queue) ? data.queue : [];
    state.deletedOfficialIds = Array.isArray(data.deletedOfficialIds) ? data.deletedOfficialIds : [];
    state.selectedPack = state.packs[0]?.id || '';
    state.selectedSection = 'main';
    state.selectedHymn = null;
    state.slideIndex = 0;
    await saveState();
    renderAll();
    broadcastState();
    alert('Complete library backup imported successfully.');
  } catch (error) {
    console.error(error);
    alert('The selected file is not a valid MyHymnal backup.');
  }
}

async function restoreSelectedFromOfficial() {
  const hymn = currentHymn();
  if (!hymn) return alert('Select a hymn first.');
  const match = officialHymnById(hymn.id);
  if (!match) return alert('This is a local-only hymn and has no official version to restore.');
  if (!confirm('Replace the local version with the official version?')) return;
  const pack = currentPack();
  const index = pack.hymns.findIndex((item) => item.id === hymn.id);
  pack.hymns[index] = clone(match.hymn);
  state.deletedOfficialIds = state.deletedOfficialIds.filter((id) => id !== hymn.id);
  state.slideIndex = 0;
  await saveState();
  renderAll();
  broadcastState();
  $('adminDialog').close();
}

async function checkUpdates() {
  const status = $('updateStatus');
  status.textContent = 'Checking the official library…';
  $('mergeSafeBtn').hidden = true;
  try {
    pendingOfficialLibrary = await fetchOfficialLibrary(true);
    const comparison = mergeOfficialIntoLocal(state.packs, pendingOfficialLibrary, state.deletedOfficialIds);
    status.innerHTML = `Release <strong>${escapeHtml(pendingOfficialLibrary.release || 'unknown')}</strong><br>
      New songs: <strong>${comparison.additions}</strong><br>
      Safe official replacements: <strong>${comparison.replacements}</strong><br>
      Local edits protected: <strong>${comparison.protectedEdits}</strong>.`;
    $('mergeSafeBtn').hidden = comparison.additions === 0 && comparison.replacements === 0;
    if ($('mergeSafeBtn').hidden) status.innerHTML += '<br>Your safe library content is current.';
  } catch (error) {
    console.error(error);
    pendingOfficialLibrary = null;
    status.textContent = 'The update check failed. Your local library was not changed.';
  }
}

async function applySafeUpdates() {
  if (!pendingOfficialLibrary) return;
  const merged = mergeOfficialIntoLocal(state.packs, pendingOfficialLibrary, state.deletedOfficialIds);
  state.packs = merged.packs;
  officialLibrary = pendingOfficialLibrary;
  pendingOfficialLibrary = null;
  await saveState();
  renderAll();
  $('mergeSafeBtn').hidden = true;
  $('updateStatus').textContent = `Update applied: ${merged.additions} additions and ${merged.replacements} safe replacements. ${merged.protectedEdits} local edits were preserved.`;
  broadcastState();
}
