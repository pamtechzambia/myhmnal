let officialLibrary = null;
let contactConfig = { suggestionEmail: '', suggestionWhatsapp: '' };

const $ = (id) => document.getElementById(id);

function setStatus(message, error = false) {
  const status = $('suggestionStatus');
  status.textContent = message;
  status.style.color = error ? '#ff9a96' : '';
}

function slugify(value = '') {
  return String(value)
    .trim()
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

async function loadData() {
  const [libraryResponse, configResponse] = await Promise.all([
    fetch('/data/official.json'),
    fetch('/config.json').catch(() => null),
  ]);

  if (!libraryResponse.ok) throw new Error('The official hymn library could not be loaded.');
  officialLibrary = await libraryResponse.json();

  if (configResponse?.ok) {
    contactConfig = { ...contactConfig, ...(await configResponse.json()) };
  }

  $('suggestionPack').innerHTML = (officialLibrary.packs || [])
    .map((pack) => `<option value="${pack.id}">${pack.name}</option>`)
    .join('');
}

function currentPack() {
  return officialLibrary?.packs?.find((pack) => pack.id === $('suggestionPack').value) || null;
}

function autofillHymn() {
  const number = Number($('suggestionNumber').value);
  const hymn = currentPack()?.hymns?.find((item) => Number(item.number) === number);
  if (!hymn) return;
  if (!$('suggestionTitle').value.trim()) $('suggestionTitle').value = hymn.primaryTitle || hymn.secondaryTitle || '';
}

function buildSuggestion() {
  const pack = currentPack();
  const numberValue = $('suggestionNumber').value.trim();
  const recommendedText = $('recommendedText').value.trim();

  if (!pack) throw new Error('Select a language pack.');
  if (!recommendedText) throw new Error('Enter the recommended wording or complete new hymn.');

  return {
    format: 'myhymal-suggestion',
    version: 1,
    submittedAt: new Date().toISOString(),
    suggestionType: $('suggestionType').value,
    languagePack: {
      id: pack.id,
      name: pack.name,
      primaryLanguage: pack.primaryLanguage,
      secondaryLanguage: pack.secondaryLanguage,
    },
    hymn: {
      number: numberValue ? Number(numberValue) : null,
      title: $('suggestionTitle').value.trim(),
      affectedSection: $('suggestionSection').value.trim(),
      currentText: $('currentText').value.trim(),
      recommendedText,
    },
    recommendation: {
      reasonAndSource: $('suggestionReason').value.trim(),
    },
    contributor: {
      name: $('suggestionName').value.trim(),
      contact: $('suggestionContact').value.trim(),
    },
    app: {
      name: 'MyHymnal',
      release: officialLibrary?.release || null,
    },
  };
}

function suggestionFilename(suggestion) {
  const number = suggestion.hymn.number ? `-${suggestion.hymn.number}` : '';
  return `myhymal-suggestion-${slugify(suggestion.languagePack.id)}${number}-${new Date().toISOString().slice(0, 10)}.myhymalsuggestion.json`;
}

function suggestionFile(suggestion) {
  return new File(
    [`${JSON.stringify(suggestion, null, 2)}\n`],
    suggestionFilename(suggestion),
    { type: 'application/json' },
  );
}

function downloadFile(file) {
  const anchor = document.createElement('a');
  anchor.href = URL.createObjectURL(file);
  anchor.download = file.name;
  anchor.click();
  setTimeout(() => URL.revokeObjectURL(anchor.href), 1000);
}

function messageText(suggestion) {
  const number = suggestion.hymn.number ? ` ${suggestion.hymn.number}` : '';
  const title = suggestion.hymn.title ? ` – ${suggestion.hymn.title}` : '';
  return [
    `MyHymnal ${suggestion.suggestionType} suggestion`,
    `${suggestion.languagePack.name} hymn${number}${title}`,
    suggestion.hymn.affectedSection ? `Affected section: ${suggestion.hymn.affectedSection}` : '',
    'A structured suggestion file has been generated. Please review the attached file.',
  ].filter(Boolean).join('\n');
}

function getSuggestionAndFile() {
  const suggestion = buildSuggestion();
  return { suggestion, file: suggestionFile(suggestion) };
}

$('downloadSuggestionBtn').addEventListener('click', () => {
  try {
    const { file } = getSuggestionAndFile();
    downloadFile(file);
    setStatus(`Downloaded ${file.name}. Attach it to your email or WhatsApp message.`);
  } catch (error) {
    setStatus(error.message, true);
  }
});

$('shareSuggestionBtn').addEventListener('click', async () => {
  try {
    const { suggestion, file } = getSuggestionAndFile();
    const shareData = {
      title: 'MyHymnal suggestion',
      text: messageText(suggestion),
      files: [file],
    };

    if (navigator.share && navigator.canShare?.(shareData)) {
      await navigator.share(shareData);
      setStatus('Suggestion shared successfully.');
    } else {
      downloadFile(file);
      setStatus('File sharing is not supported by this browser. The attachment was downloaded instead.');
    }
  } catch (error) {
    if (error.name !== 'AbortError') setStatus(error.message, true);
  }
});

$('emailSuggestionBtn').addEventListener('click', () => {
  try {
    const { suggestion, file } = getSuggestionAndFile();
    downloadFile(file);
    const subject = `MyHymnal suggestion – ${suggestion.languagePack.name}${suggestion.hymn.number ? ` hymn ${suggestion.hymn.number}` : ''}`;
    const body = `${messageText(suggestion)}\n\nAttach the downloaded file: ${file.name}`;
    const recipient = contactConfig.suggestionEmail || '';
    window.location.href = `mailto:${encodeURIComponent(recipient)}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
    setStatus(`The attachment was downloaded. Add ${file.name} to the email before sending.`);
  } catch (error) {
    setStatus(error.message, true);
  }
});

$('whatsappSuggestionBtn').addEventListener('click', () => {
  try {
    const { suggestion, file } = getSuggestionAndFile();
    downloadFile(file);
    const number = String(contactConfig.suggestionWhatsapp || '').replace(/\D/g, '');
    const baseUrl = number ? `https://wa.me/${number}` : 'https://wa.me/';
    window.open(`${baseUrl}?text=${encodeURIComponent(`${messageText(suggestion)}\n\nAttach the downloaded file: ${file.name}`)}`, '_blank', 'noopener,noreferrer');
    setStatus(`The attachment was downloaded. Add ${file.name} to the WhatsApp conversation before sending.`);
  } catch (error) {
    setStatus(error.message, true);
  }
});

$('suggestionNumber').addEventListener('change', autofillHymn);
$('suggestionPack').addEventListener('change', autofillHymn);

loadData().catch((error) => setStatus(error.message, true));
