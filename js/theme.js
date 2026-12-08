/* Light by default; the toggle remembers dark. Runs in <head> so there's no flash. */
(() => {
  const root = document.documentElement;
  let saved = null;
  try { saved = localStorage.getItem('theme'); } catch { /* storage blocked */ }
  root.dataset.theme = saved === 'dark' ? 'dark' : 'light';

  function paint(button) {
    const dark = root.dataset.theme === 'dark';
    button.setAttribute('aria-pressed', String(dark));
    button.replaceChildren(...(window.Icons ? [Icons.el(dark ? 'sun' : 'moon')] : []), dark ? 'Light mode' : 'Dark mode');
  }

  document.addEventListener('DOMContentLoaded', () => {
    for (const button of document.querySelectorAll('[data-theme-toggle]')) {
      paint(button);
      button.addEventListener('click', () => {
        root.dataset.theme = root.dataset.theme === 'dark' ? 'light' : 'dark';
        try { localStorage.setItem('theme', root.dataset.theme); } catch { /* fine */ }
        document.querySelectorAll('[data-theme-toggle]').forEach(paint);
      });
    }
  });
})();
