const scripts = ['/js/core.js', '/js/ui.js', '/js/presentation-enhancements.js', '/js/admin.js', '/js/start.js'];
for (const source of scripts) {
  await new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = source;
    script.async = false;
    script.onload = resolve;
    script.onerror = () => reject(new Error(`Could not load ${source}`));
    document.head.appendChild(script);
  });
}
