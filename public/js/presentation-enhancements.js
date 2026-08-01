let activePresentationConnection = null;
const MOBILE_BREAKPOINT = 860;

function isMobileWorkspace() {
  return window.matchMedia(`(max-width: ${MOBILE_BREAKPOINT}px)`).matches;
}

function setMobileView(view, persist = true) {
  const resolved = view === 'presenter' ? 'presenter' : 'library';
  document.body.dataset.mobileView = resolved;
  document.querySelectorAll('[data-mobile-view]').forEach((button) => {
    if (!button.classList.contains('mobile-view-button')) return;
    const active = button.dataset.mobileView === resolved;
    button.classList.toggle('active', active);
    button.setAttribute('aria-pressed', String(active));
  });
  if (persist) {
    try { sessionStorage.setItem('myhymal-mobile-view', resolved); } catch {}
  }
  if (resolved === 'presenter') requestAnimationFrame(fitStageToScreen);
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

function updateFontIndicator() {
  const indicator = $('fontScaleValue');
  if (!indicator) return;
  indicator.textContent = `${Math.round(state.settings.fontScale * 100)}%`;
  const stageScale = Number($('stage')?.dataset.autoFitScale);
  indicator.title = Number.isFinite(stageScale) && Math.abs(stageScale - state.settings.fontScale) > .01
    ? `Selected ${Math.round(state.settings.fontScale * 100)}%; fitted on this screen to ${Math.round(stageScale * 100)}%`
    : `Screen font size ${Math.round(state.settings.fontScale * 100)}%`;
}

function renderSeparatedTitle() {
  const card = $('songTitleCard');
  const stage = $('stage');
  const hymn = currentHymn();
  const slide = hymn?.slides?.[state.slideIndex];

  if (!card) return;
  if (!hymn || !slide) {
    card.hidden = true;
    card.innerHTML = '';
    return;
  }

  card.hidden = false;
  card.innerHTML = `
    <span class="song-title-number">${escapeHtml(hymn.number)}</span>
    <div class="song-title-copy">
      <span class="song-title-kicker">Hymn title</span>
      <h2>${escapeHtml(hymn.primaryTitle)}</h2>
      ${hymn.secondaryTitle ? `<p>${escapeHtml(hymn.secondaryTitle)}</p>` : ''}
    </div>
    <span class="song-title-slide">${escapeHtml(slide.label || `Slide ${state.slideIndex + 1}`)} · ${state.slideIndex + 1}/${hymn.slides.length}</span>`;

  const content = stage?.querySelector('.stage-content');
  if (!content) return;
  content.querySelector('.stage-heading')?.remove();
  content.classList.add('lyrics-only');
  if (!content.querySelector('.stage-verse-bar')) {
    content.insertAdjacentHTML('afterbegin', `
      <div class="stage-verse-bar">
        <span>${escapeHtml(slide.label || `Slide ${state.slideIndex + 1}`)}</span>
        <span>${escapeHtml(currentPack()?.name || '')}</span>
      </div>`);
  }
}

function fitStageToScreen() {
  const stage = $('stage');
  const content = stage?.querySelector('.stage-content');
  const lyrics = content?.querySelector('.lyrics-block');
  if (!stage || !content || !lyrics || stage.classList.contains('screen-black') || stage.classList.contains('screen-white')) return;

  const preferred = Math.min(1.6, Math.max(0.6, Number(state.settings.fontScale) || 1));
  let effective = preferred;
  stage.style.setProperty('--font-scale', effective);

  const fits = () => (
    content.scrollHeight <= content.clientHeight + 2
    && content.scrollWidth <= content.clientWidth + 2
    && lyrics.scrollHeight <= lyrics.clientHeight + 2
    && lyrics.scrollWidth <= lyrics.clientWidth + 2
  );

  while (!fits() && effective > 0.42) {
    effective = Math.max(0.42, effective - 0.03);
    stage.style.setProperty('--font-scale', effective.toFixed(2));
  }

  stage.dataset.autoFitScale = effective.toFixed(2);
  updateFontIndicator();
}

function sendToPresentation() {
  if (!activePresentationConnection || activePresentationConnection.state !== 'connected') return;
  try {
    activePresentationConnection.send(JSON.stringify({ type: 'state', payload: presentationPayload() }));
  } catch (error) {
    console.warn('Second-screen message failed.', error);
  }
}

async function startSecondScreen() {
  const receiverUrl = new URL('/presenter.html?receiver=1', location.origin).href;

  if ('PresentationRequest' in window) {
    try {
      const request = new PresentationRequest([receiverUrl]);
      activePresentationConnection = await request.start();
      activePresentationConnection.addEventListener('connect', () => {
        sendToPresentation();
        updateCastStatus('Connected to second screen');
      });
      activePresentationConnection.addEventListener('message', (event) => {
        let message = event.data;
        if (typeof message === 'string') {
          try { message = JSON.parse(message); } catch { return; }
        }
        if (message?.type === 'request-state') sendToPresentation();
      });
      activePresentationConnection.addEventListener('close', () => updateCastStatus('Second screen disconnected'));
      activePresentationConnection.addEventListener('terminate', () => updateCastStatus('Second screen ended'));
      sendToPresentation();
      updateCastStatus('Connecting…');
      return;
    } catch (error) {
      const expectedFallback = ['NotAllowedError', 'NotFoundError', 'NotSupportedError', 'AbortError'].includes(error?.name);
      if (error?.name === 'NotFoundError') {
        updateCastStatus('No compatible cast screen was found. Opening the audience-window fallback.');
      } else if (error?.name === 'NotAllowedError' || error?.name === 'AbortError') {
        updateCastStatus('Direct casting was cancelled. Opening the audience-window fallback.');
      } else if (error?.name === 'NotSupportedError') {
        updateCastStatus('Direct casting is not supported by this browser. Opening the audience-window fallback.');
      }
      if (!expectedFallback) console.warn('Unexpected second-screen failure.', error);
    }
  } else {
    updateCastStatus('Direct casting is not supported by this browser. Opening the audience-window fallback.');
  }

  openAudienceWindow();
  const dialog = $('castHelpDialog');
  if (dialog?.showModal) dialog.showModal();
}

function updateCastStatus(message) {
  const status = $('castStatus');
  if (status) status.textContent = message;
}

const originalBindEvents = bindEvents;
bindEvents = function enhancedBindEvents() {
  originalBindEvents();

  $('castBtn')?.addEventListener('click', startSecondScreen);
  $('fitTextBtn')?.addEventListener('click', () => {
    fitStageToScreen();
    updateCastStatus('Lyrics fitted to the available screen');
  });

  $('mobileViewNav')?.addEventListener('click', (event) => {
    const button = event.target.closest('.mobile-view-button');
    if (button) setMobileView(button.dataset.mobileView);
  });

  let storedView = 'library';
  try { storedView = sessionStorage.getItem('myhymal-mobile-view') || 'library'; } catch {}
  setMobileView(storedView, false);

  window.addEventListener('resize', () => {
    if (!isMobileWorkspace()) document.body.dataset.mobileView = 'presenter';
    requestAnimationFrame(fitStageToScreen);
  });
  window.addEventListener('orientationchange', () => setTimeout(fitStageToScreen, 180));

  window.addEventListener('keydown', (event) => {
    if (event.target.matches('input, textarea, select')) return;
    if (event.key === '+' || event.key === '=') changeFont(0.1);
    if (event.key === '-' || event.key === '_') changeFont(-0.1);
  });
};

const originalRenderStage = renderStage;
renderStage = function enhancedRenderStage() {
  originalRenderStage();
  renderSeparatedTitle();
  updateFontIndicator();
  requestAnimationFrame(fitStageToScreen);
};

const originalSelectHymn = selectHymn;
selectHymn = async function enhancedSelectHymn(...args) {
  await originalSelectHymn(...args);
  if (isMobileWorkspace()) setMobileView('presenter');
};

const originalBroadcastState = broadcastState;
broadcastState = function enhancedBroadcastState() {
  originalBroadcastState();
  sendToPresentation();
};

const originalChangeFont = changeFont;
changeFont = async function enhancedChangeFont(delta) {
  state.settings.fontScale = Math.min(1.6, Math.max(0.6, Math.round((state.settings.fontScale + delta) * 100) / 100));
  await saveState();
  renderStage();
  broadcastState();
};
