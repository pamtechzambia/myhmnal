function bindEvents() {
  const installButton = $('installBtn');
  if (installButton) installButton.hidden = true;

  window.addEventListener('beforeinstallprompt', () => {
    deferredInstallPrompt = null;
    if (installButton) installButton.hidden = true;
  });

  window.addEventListener('appinstalled', () => {
    deferredInstallPrompt = null;
    if (installButton) installButton.hidden = true;
  });

  $('languageSelect').addEventListener('change', async (event) => {
    state.selectedPack = event.target.value;
    state.selectedHymn = null;
    state.slideIndex = 0;
    await saveState();
    renderAll();
    broadcastState();
  });

  $('searchInput').addEventListener('input', renderList);
  $('numberGoBtn').addEventListener('click', jumpToNumber);
  $('numberInput').addEventListener('keydown', (event) => {
    if (event.key === 'Enter') jumpToNumber();
  });

  document.querySelectorAll('.tab').forEach((button) => {
    button.addEventListener('click', async () => {
      setSection(button.dataset.section);
      state.selectedHymn = null;
      state.slideIndex = 0;
      await saveState();
      renderList();
      renderStage();
      broadcastState();
    });
  });

  $('prevBtn').addEventListener('click', () => moveSlide(-1));
  $('nextBtn').addEventListener('click', () => moveSlide(1));
  $('blackBtn').addEventListener('click', () => toggleScreenMode('black'));
  $('whiteBtn').addEventListener('click', () => toggleScreenMode('white'));
  $('englishBtn').addEventListener('click', toggleEnglish);
  $('fontDownBtn').addEventListener('click', () => changeFont(-0.1));
  $('fontUpBtn').addEventListener('click', () => changeFont(0.1));
  $('fullscreenBtn').addEventListener('click', toggleFullscreen);
  $('presentBtn').addEventListener('click', openAudienceWindow);
  $('adminBtn').addEventListener('click', () => openLocalAdmin(currentHymn()?.id || null));

  $('slideButtons').addEventListener('click', (event) => {
    const button = event.target.closest('[data-slide-index]');
    if (!button) return;
    state.slideIndex = Number(button.dataset.slideIndex);
    renderStage();
    saveState();
    broadcastState();
  });

  $('addQueueBtn').addEventListener('click', addCurrentToQueue);
  $('nextQueueBtn').addEventListener('click', openNextQueueHymn);
  $('clearQueueBtn').addEventListener('click', async () => {
    state.queue = [];
    await saveState();
    renderQueue();
  });
  $('queueList').addEventListener('click', handleQueueClick);

  $('addVerseBtn').addEventListener('click', () => addAdminSlide('verse'));
  $('addRefrainBtn').addEventListener('click', () => addAdminSlide('refrain'));
  $('adminSlides').addEventListener('click', handleAdminSlideAction);
  $('saveHymnBtn').addEventListener('click', saveAdminHymn);
  $('duplicateHymnBtn').addEventListener('click', duplicateAdminHymn);
  $('archiveHymnBtn').addEventListener('click', archiveAdminHymn);
  $('deleteHymnBtn').addEventListener('click', deleteAdminHymn);
  $('newHymnBtn').addEventListener('click', () => openLocalAdmin(null));

  $('exportBtn').addEventListener('click', exportLibrary);
  $('importInput').addEventListener('change', importLibrary);
  $('restoreOfficialBtn').addEventListener('click', restoreSelectedFromOfficial);
  $('checkUpdatesBtn').addEventListener('click', checkUpdates);
  $('mergeSafeBtn').addEventListener('click', applySafeUpdates);

  window.addEventListener('keydown', handleKeyboard);

  channel?.addEventListener('message', (event) => {
    if (event.data?.type === 'request-state') broadcastState();
  });
}

function setSection(section) {
  state.selectedSection = section === 'chorus' ? 'chorus' : 'main';
  document.querySelectorAll('.tab').forEach((button) => {
    button.classList.toggle('active', button.dataset.section === state.selectedSection);
  });
}

function renderAll() {
  const pack = currentPack();
  $('languageSelect').innerHTML = state.packs
    .map((item) => `<option value="${escapeHtml(item.id)}">${escapeHtml(item.name)}</option>`)
    .join('');
  $('languageSelect').value = pack?.id || '';
  $('adminLanguage').innerHTML = $('languageSelect').innerHTML;
  $('packBadge').textContent = pack?.name || '';
  setSection(state.selectedSection);
  renderSummary();
  renderList();
  renderStage();
  renderQueue();
}

function renderSummary() {
  const pack = currentPack();
  const total = state.packs.reduce((sum, item) => sum + (item.hymns || []).filter((hymn) => !hymn.archived).length, 0);
  const main = (pack?.hymns || []).filter((hymn) => hymn.section === 'main' && !hymn.archived).length;
  const chorus = (pack?.hymns || []).filter((hymn) => hymn.section === 'chorus' && !hymn.archived).length;
  $('librarySummary').textContent = `${total.toLocaleString()} songs loaded · ${officialLibrary?.release ? `release ${officialLibrary.release}` : 'offline library'}`;
  $('packCounts').innerHTML = `<strong>${main}</strong> main hymns <span>·</span> <strong>${chorus}</strong> choruses`;
}

function renderList() {
  const pack = currentPack();
  const query = $('searchInput').value.trim().toLocaleLowerCase();
  const hymns = (pack?.hymns || [])
    .filter((hymn) => hymn.section === state.selectedSection)
    .filter((hymn) => !hymn.archived || hymn.id === state.selectedHymn)
    .filter((hymn) => {
      const searchable = [hymn.number, hymn.primaryTitle, hymn.secondaryTitle, ...(hymn.references || [])]
        .join(' ')
        .toLocaleLowerCase();
      return !query || searchable.includes(query);
    })
    .sort((a, b) => Number(a.number) - Number(b.number) || String(a.primaryTitle).localeCompare(String(b.primaryTitle)));

  if (!hymns.length) {
    $('hymnList').innerHTML = '<p class="stage-empty list-empty">No songs match this search.</p>';
    return;
  }

  $('hymnList').innerHTML = hymns.map((hymn) => `
    <button class="hymn-item ${hymn.id === state.selectedHymn ? 'active' : ''} ${hymn.archived ? 'archived' : ''}" data-id="${escapeHtml(hymn.id)}" type="button">
      <span class="hymn-number">${escapeHtml(hymn.number)}</span>
      <span class="hymn-title">
        <strong>${escapeHtml(hymn.primaryTitle)}</strong>
        <small>${escapeHtml(hymn.secondaryTitle || 'Primary language only')}</small>
        ${hymn.localEdited ? '<em>Local edit</em>' : ''}${hymn.archived ? '<em>Archived</em>' : ''}
      </span>
    </button>`).join('');

  $('hymnList').querySelectorAll('.hymn-item').forEach((button) => {
    button.addEventListener('click', () => selectHymn(button.dataset.id));
    button.addEventListener('dblclick', () => openLocalAdmin(button.dataset.id));
  });
}

async function selectHymn(id, packId = state.selectedPack) {
  const pack = state.packs.find((item) => item.id === packId);
  const hymn = pack?.hymns.find((item) => item.id === id);
  if (!pack || !hymn || hymn.archived) return;
  state.selectedPack = pack.id;
  state.selectedSection = hymn.section || 'main';
  state.selectedHymn = hymn.id;
  state.slideIndex = 0;
  await saveState();
  renderAll();
  broadcastState();
}

function jumpToNumber() {
  const number = Number($('numberInput').value);
  if (!Number.isInteger(number) || number < 1) return;
  const pack = currentPack();
  const hymn = (pack?.hymns || []).find((item) => Number(item.number) === number && item.section === state.selectedSection && !item.archived)
    || (pack?.hymns || []).find((item) => Number(item.number) === number && !item.archived);
  if (!hymn) {
    $('numberInput').setCustomValidity(`Hymn ${number} was not found in ${pack?.name || 'this pack'}.`);
    $('numberInput').reportValidity();
    setTimeout(() => $('numberInput').setCustomValidity(''), 1200);
    return;
  }
  selectHymn(hymn.id);
}

function renderStage() {
  const hymn = currentHymn();
  const slide = hymn?.slides?.[state.slideIndex];
  const stage = $('stage');
  stage.classList.toggle('screen-black', state.screenMode === 'black');
  stage.classList.toggle('screen-white', state.screenMode === 'white');
  stage.style.setProperty('--font-scale', state.settings.fontScale);

  $('blackBtn').classList.toggle('active-mode', state.screenMode === 'black');
  $('whiteBtn').classList.toggle('active-mode', state.screenMode === 'white');
  $('englishBtn').textContent = `English: ${state.settings.showEnglish ? 'on' : 'off'}`;
  $('englishBtn').classList.toggle('active-mode', state.settings.showEnglish);

  if (!hymn || !slide) {
    stage.innerHTML = '<div class="stage-empty"><p>Select a hymn to begin.</p><small>Use search, a hymn number, or the list on the left.</small></div>';
    $('hymnMeta').textContent = 'Select a hymn';
    $('slideMeta').textContent = '';
    $('slideButtons').innerHTML = '';
    $('currentPreview').textContent = 'No slide selected';
    $('nextPreview').textContent = 'No next slide';
    return;
  }

  const primary = slide.primary || [];
  const secondary = slide.secondary || [];
  const showSecondary = state.settings.showEnglish && secondary.length > 0;
  const density = primary.join(' ').length + (showSecondary ? secondary.join(' ').length : 0);
  const densityClass = density > 560 ? 'density-high' : density > 360 ? 'density-medium' : 'density-normal';
  const references = (hymn.references || []).join(' · ');

  $('hymnMeta').textContent = `${hymn.number}. ${hymn.primaryTitle}`;
  $('slideMeta').textContent = `${slide.label || `Slide ${state.slideIndex + 1}`} · ${state.slideIndex + 1}/${hymn.slides.length}`;
  stage.innerHTML = `
    <div class="stage-content ${densityClass}">
      <div class="stage-heading">
        <span class="stage-number">${escapeHtml(hymn.number)}</span>
        <div>
          <h2 class="stage-title">${escapeHtml(hymn.primaryTitle)}</h2>
          ${hymn.secondaryTitle ? `<p class="stage-subtitle">${escapeHtml(hymn.secondaryTitle)}</p>` : ''}
        </div>
        <span class="stage-label">${escapeHtml(slide.label || '')}</span>
      </div>
      <div class="lyrics-block">
        <p class="primary-lyrics">${escapeHtml(primary.join('\n'))}</p>
        ${showSecondary ? `<p class="english-lyrics">${escapeHtml(secondary.join('\n'))}</p>` : ''}
      </div>
      <div class="stage-footer">
        <span>${escapeHtml(currentPack()?.primaryLanguage || '')}${showSecondary ? ` · ${escapeHtml(currentPack()?.secondaryLanguage || 'English')}` : ''}</span>
        <span>${escapeHtml(references || hymn.tune || '')}</span>
      </div>
    </div>`;

  $('slideButtons').innerHTML = hymn.slides.map((item, index) => {
    const isRefrain = item.type === 'refrain' || /refrain|chorus|ciindululo|chibwekesho/i.test(item.label || '');
    const shortLabel = isRefrain ? 'R' : `V${(item.label || '').match(/\d+/)?.[0] || index + 1}`;
    return `<button type="button" class="slide-chip ${index === state.slideIndex ? 'active' : ''} ${isRefrain ? 'refrain-chip' : ''}" data-slide-index="${index}" title="${escapeHtml(item.label || `Slide ${index + 1}`)}">${shortLabel}</button>`;
  }).join('');

  renderPreviews(hymn);
}

function previewMarkup(slide, emptyText) {
  if (!slide) return `<span class="muted">${escapeHtml(emptyText)}</span>`;
  const firstPrimary = (slide.primary || []).slice(0, 2).join(' ');
  const firstEnglish = (slide.secondary || []).slice(0, 1).join(' ');
  return `<strong>${escapeHtml(slide.label || '')}</strong><p>${escapeHtml(firstPrimary)}</p>${state.settings.showEnglish && firstEnglish ? `<small>${escapeHtml(firstEnglish)}</small>` : ''}`;
}

function renderPreviews(hymn) {
  $('currentPreview').innerHTML = previewMarkup(hymn.slides[state.slideIndex], 'No slide selected');
  $('nextPreview').innerHTML = previewMarkup(hymn.slides[state.slideIndex + 1], 'End of hymn');
}

async function moveSlide(direction) {
  const hymn = currentHymn();
  if (!hymn?.slides?.length) return;
  const target = state.slideIndex + direction;
  if (target >= hymn.slides.length && direction > 0 && state.queue.length) {
    await openNextQueueHymn();
    return;
  }
  state.slideIndex = Math.max(0, Math.min(hymn.slides.length - 1, target));
  await saveState();
  renderStage();
  broadcastState();
}

async function toggleScreenMode(mode) {
  state.screenMode = state.screenMode === mode ? 'normal' : mode;
  await saveState();
  renderStage();
  broadcastState();
}

async function toggleEnglish() {
  state.settings.showEnglish = !state.settings.showEnglish;
  await saveState();
  renderStage();
  broadcastState();
}

async function changeFont(delta) {
  state.settings.fontScale = Math.min(1.35, Math.max(0.75, Math.round((state.settings.fontScale + delta) * 100) / 100));
  await saveState();
  renderStage();
  broadcastState();
}

async function toggleFullscreen() {
  if (document.fullscreenElement) {
    await document.exitFullscreen?.();
  } else {
    await $('stage').requestFullscreen?.();
  }
}

function handleKeyboard(event) {
  if (event.target.matches('input, textarea, select')) return;
  if (event.key === 'ArrowLeft') moveSlide(-1);
  if (event.key === 'ArrowRight' || event.key === ' ') {
    event.preventDefault();
    moveSlide(1);
  }
  const key = event.key.toLowerCase();
  if (key === 'b') toggleScreenMode('black');
  if (key === 'w') toggleScreenMode('white');
  if (key === 'e') toggleEnglish();
  if (key === 'f') toggleFullscreen();
}

function presentationPayload() {
  return {
    pack: currentPack() ? {
      id: currentPack().id,
      name: currentPack().name,
      primaryLanguage: currentPack().primaryLanguage,
      secondaryLanguage: currentPack().secondaryLanguage,
    } : null,
    hymn: currentHymn(),
    slideIndex: state.slideIndex,
    screenMode: state.screenMode,
    settings: state.settings,
    sentAt: Date.now(),
  };
}

function broadcastState() {
  const message = { type: 'state', payload: presentationPayload() };
  channel?.postMessage(message);
  try {
    localStorage.setItem(STORAGE_BROADCAST_KEY, JSON.stringify(message));
  } catch (error) {
    console.warn('Presentation state could not be mirrored to localStorage.', error);
  }
}

function openAudienceWindow() {
  const audience = window.open('/presenter.html', 'myhymal-audience', 'width=1280,height=720');
  setTimeout(() => {
    broadcastState();
    audience?.focus();
  }, 350);
}

async function addCurrentToQueue() {
  const hymn = currentHymn();
  if (!hymn) return;
  const exists = state.queue.some((item) => item.packId === state.selectedPack && item.hymnId === hymn.id);
  if (!exists) state.queue.push({ packId: state.selectedPack, hymnId: hymn.id });
  await saveState();
  renderQueue();
}

function renderQueue() {
  const rows = state.queue.map((item, index) => {
    const { pack, hymn } = findQueueHymn(item);
    if (!hymn) return '';
    const active = hymn.id === state.selectedHymn && pack?.id === state.selectedPack;
    return `<div class="queue-item ${active ? 'active' : ''}" data-index="${index}">
      <button type="button" class="queue-open" data-action="open"><span>${index + 1}</span><strong>${escapeHtml(hymn.number)}. ${escapeHtml(hymn.primaryTitle)}</strong><small>${escapeHtml(pack?.primaryLanguage || '')}</small></button>
      <button type="button" class="queue-remove" data-action="remove" aria-label="Remove from queue">×</button>
    </div>`;
  }).filter(Boolean);
  $('queueList').innerHTML = rows.length ? rows.join('') : '<p class="muted queue-empty">No hymns queued.</p>';
}

async function handleQueueClick(event) {
  const row = event.target.closest('.queue-item');
  if (!row) return;
  const index = Number(row.dataset.index);
  const item = state.queue[index];
  if (!item) return;
  if (event.target.closest('[data-action="remove"]')) {
    state.queue.splice(index, 1);
    await saveState();
    renderQueue();
    return;
  }
  const { hymn } = findQueueHymn(item);
  if (hymn) selectHymn(hymn.id, item.packId);
}

async function openNextQueueHymn() {
  if (!state.queue.length) return;
  let index = state.queue.findIndex((item) => item.packId === state.selectedPack && item.hymnId === state.selectedHymn);
  index = index < 0 ? 0 : (index + 1) % state.queue.length;
  const item = state.queue[index];
  const { hymn } = findQueueHymn(item);
  if (hymn) await selectHymn(hymn.id, item.packId);
}
