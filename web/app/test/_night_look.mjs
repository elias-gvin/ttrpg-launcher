// Throwaway: screenshots of the appearance rows (2026-12-19) in Game settings.
export default async ({ p, click, fill, shot, sleep }) => {
  const toTheme = () => p.evaluate(() => { const el = document.querySelector('[data-anchor=theme]'); window.scrollTo({ top: el.getBoundingClientRect().top + scrollY - 40, behavior: 'instant' }); });
  await toTheme(); await sleep(400); await shot('1-plain');
  await click('[data-card=look] [data-font-pick=serif]');
  await click('[data-card=look] [data-bg-swatch=blue]');
  await click('[data-card=look] [data-accent-swatch="#4faa5d"]');
  await toTheme(); await sleep(400); await shot('2-serif-blue-green');
  await click('[data-card=look] [data-font-pick=mono]');
  await click('[data-card=look] [data-bg-swatch=rose]');
  await fill('[data-card=look] [data-accent-pick]', '#ffe066');
  await toTheme(); await sleep(400); await shot('3-mono-rose-own');
  await click('[data-card=look] [data-font-pick=rounded]');
  await fill('[data-card=look] [data-bg-pick]', '#00aa88');
  await toTheme(); await sleep(400); await shot('4-rounded-ownbg');
  await click('[data-game-theme-all]'); await sleep(800);
  await click('[data-card=look] [data-bg-swatch=plum]'); await sleep(1200);
  await toTheme(); await sleep(400); await shot('5-forall-plum');
  await click('[data-act=look-reset]'); await sleep(1200);
  await toTheme(); await sleep(400); await shot('6-reset');
};
