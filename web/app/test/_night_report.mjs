export default async ({ p, click, shot, sleep }) => {
  await click('.gs-nav [data-act=report-problem], [data-report] [data-act=report-problem]');
  await sleep(300);
  await p.evaluate(() => { const el = document.querySelector('[data-report-text]'); Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set.call(el, 'The board froze when I pressed Show.\nTwice, both times after a reload.'); el.dispatchEvent(new Event('input', { bubbles: true })); });
  await sleep(300);
  await shot('form');
};
