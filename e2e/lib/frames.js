// Records everything the page ever shows, from the first paint on.
const { normalize, PRAYER } = require('./browser');

async function recordFrames(page) {
  await page.addInitScript(prayer => {
    window.__frames = [];
    const record = () => {
      const main = document.querySelector('main');
      if (!main) return;
      const box = document.querySelector(prayer);
      const frame = {
        main: main.innerText,
        prayer: box ? box.innerText : '',
        dot: [...main.querySelectorAll('.bg-green-400')]
          .map(e => e.parentElement.innerText.trim())
          .join(),
      };
      if (JSON.stringify(frame) !== JSON.stringify(window.__frames.at(-1)))
        window.__frames.push(frame);
    };
    new MutationObserver(record).observe(document, {
      subtree: true,
      childList: true,
      characterData: true,
      attributes: true,
    });
  }, PRAYER);
}

const frames = async page =>
  (await page.evaluate(() => window.__frames)).map(f => ({
    ...f,
    main: normalize(f.main),
    prayer: normalize(f.prayer),
  }));

module.exports = { recordFrames, frames };
