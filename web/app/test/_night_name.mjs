export default async ({ p, fill, shot, sleep }) => {
  await p.evaluate(() => { const el = document.querySelector('[data-anchor=you]'); window.scrollTo({ top: el.getBoundingClientRect().top + scrollY - 40, behavior: 'instant' }); });
  await fill('input.gm-name', 'Keeper of Tales');
  await sleep(400);
  await shot('draft');
};
