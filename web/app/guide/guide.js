const themes = new Set(['system', 'light', 'dark']);
let preferred = 'system';
try {
  const saved = localStorage.getItem('guide.theme');
  if (themes.has(saved)) preferred = saved;
} catch {
  // The chosen theme still applies until the page closes.
}
document.documentElement.dataset.theme = preferred;

window.addEventListener('DOMContentLoaded', () => {
  const theme = document.querySelector('#theme');
  theme.value = preferred;
  theme.closest('label').hidden = false;
  theme.addEventListener('change', () => {
    document.documentElement.dataset.theme = theme.value;
    try {
      localStorage.setItem('guide.theme', theme.value);
    } catch {
      // The chosen theme still applies until the page closes.
    }
  });

  const dialog = document.querySelector('#search');
  if (!dialog.showModal) return;
  const trigger = document.querySelector('[data-search-open]');
  const input = document.querySelector('#search-query');
  const results = document.querySelector('#search-results');
  const status = document.querySelector('#search-status');
  const root = document.body.dataset.guideRoot;
  let index;

  function openSearch() {
    if (!dialog.open) dialog.showModal();
    input.focus();
    input.select();
  }

  async function search() {
    const terms = input.value.toLowerCase().trim().split(/\s+/).filter(Boolean);
    results.replaceChildren();
    if (!terms.length) {
      status.textContent = 'Enter words to find in the guide.';
      return;
    }
    status.textContent = 'Searching…';
    try {
      index ??= fetch(`${root}search.json`).then((response) => {
        if (!response.ok) throw new Error('Search index unavailable');
        return response.json();
      });
      const sections = await index;
      if (terms.join(' ') !== input.value.toLowerCase().trim().replace(/\s+/g, ' ')) return;
      const matches = sections.flatMap((entry) => {
        const heading = entry.heading.toLowerCase();
        const text = entry.text.toLowerCase();
        const page = entry.page.toLowerCase();
        if (!terms.every((term) => heading.includes(term) || text.includes(term) || page.includes(term))) return [];
        const score = terms.reduce((total, term) => total + (heading.includes(term) ? 4 : text.includes(term) ? 2 : 1), 0);
        return [{ entry, score }];
      }).sort((a, b) => b.score - a.score);
      results.replaceChildren();
      status.textContent = matches.length > 12 ? `Showing 12 of ${matches.length} matches.`
        : matches.length ? `${matches.length} ${matches.length === 1 ? 'match' : 'matches'}.`
          : 'No matches. Try a different word or browse the guide sections.';
      for (const { entry } of matches.slice(0, 12)) {
        const item = document.createElement('li');
        const link = document.createElement('a');
        const context = document.createElement('small');
        const excerpt = document.createElement('p');
        link.href = `${root}${entry.path}`;
        link.textContent = entry.heading;
        context.textContent = entry.page;
        const text = entry.text.trim();
        const positions = terms.map((term) => text.toLowerCase().indexOf(term)).filter((position) => position >= 0);
        const start = positions.length ? Math.max(0, Math.min(...positions) - 48) : 0;
        excerpt.textContent = `${start ? '…' : ''}${text.slice(start, start + 140)}${text.length > start + 140 ? '…' : ''}`;
        link.append(context, excerpt);
        item.append(link);
        results.append(item);
      }
    } catch {
      index = undefined;
      status.textContent = 'Search is unavailable. Try again or browse the guide sections.';
    }
  }

  trigger.hidden = false;
  trigger.addEventListener('click', openSearch);
  input.addEventListener('input', () => void search());
  dialog.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') {
      event.preventDefault();
      dialog.close();
    }
  });
  results.addEventListener('click', (event) => {
    if (event.target.closest('a')) dialog.close();
  });
  document.addEventListener('keydown', (event) => {
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
      event.preventDefault();
      openSearch();
    }
  });
});
