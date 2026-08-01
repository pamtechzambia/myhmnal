boot().catch((error) => {
  console.error(error);
  document.body.innerHTML = `<main class="fatal-error"><h1>MyHymnal could not start</h1><p>${escapeHtml(error.message)}</p><button onclick="location.reload()">Reload</button></main>`;
});
