export default async ({ p, click, shot, sleep }) => {
  await p.evaluate(() => { const el = document.querySelector('[data-anchor=theme]'); window.scrollTo({ top: el.getBoundingClientRect().top + scrollY - 40, behavior: 'instant' }); });
  await sleep(400); await shot('theme-in-view');
  await click('.gs-nav [data-nav=files]'); await sleep(1500); await shot('files-open');
};
