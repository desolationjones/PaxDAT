// Edit an existing project (capture 102726A) through the UI: drum hits, an MPE note,
// Usage: start the dev server (npm run dev), then
//   PAXDAT_URL=http://127.0.0.1:5173/ OUT=/some/dir node apps/web/e2e/edit-existing.cjs
// Needs playwright-core and its Firefox (npx playwright-core install firefox).
// CARD=<folder> is a copy of the card holding capture 102726A (e.g. from card-extract.sh).
// The zip it saves can go onto the emulator's card with emu/scripts/card-put.sh,
// for the device round-trip in docs/DEVICE_TESTS.md.
// pattern ×2, an FX value. Saves the changes as a zip.
const { firefox } = require('playwright-core');
const OUT = process.env.OUT || require('node:os').tmpdir();
const URL = process.env.PAXDAT_URL || 'http://127.0.0.1:5173/';
const mode = (page, m) => page.click(`.modes button:text-is("${m}")`);
(async () => {
  const browser = await firefox.launch();
  const page = await browser.newPage({ viewport: { width: 1500, height: 1000 }, acceptDownloads: true });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  page.on('dialog', (d) => d.accept());
  await page.goto(URL);
  await page.setInputFiles('input[type=file]', process.env.CARD);
  await page.waitForSelector('.top');
  await page.selectOption('.proj select', { label: '102726A' });

  // Track 4 (DRUM): snare (lane 6, row 2) on steps 5 and 13, a hat (lane 5) on step 3
  await page.click('.trk >> nth=3');
  await mode(page, 'STEP');
  const grid = page.locator('svg.grid');
  const rowY = (lane) => [8, 9, 10, 11, 12, 13, 14, 15, 0, 1, 2, 3, 4, 5, 6, 7].indexOf(lane) * 14 + 7;
  for (const [step, lane] of [[4, 6], [12, 6], [2, 5]]) await grid.click({ position: { x: step * 32 + 6, y: rowY(lane) } });
  await page.screenshot({ path: OUT + '/e2e2-drums.png' });

  // Track 2 (MPE): a note at step 9, D5
  await page.click('.trk >> nth=1');
  const y = (p) => (127 - p) * 14 + 7;
  await grid.click({ position: { x: 8 * 32 + 6, y: y(62) } });
  await page.screenshot({ path: OUT + '/e2e2-mpe.png' });

  // Track 1: pattern 1 ×2
  await page.click('.trk >> nth=0');
  await mode(page, 'PATTERN');
  await page.click('text=Double (×2)');

  // Track 1: first FX parameter +3
  await mode(page, 'EFFECTS');
  const cells = page.locator('.fx .enc');
  console.log('fx cells', await cells.count());
  if (await cells.count()) {
    await cells.nth(0).hover();
    for (let i = 0; i < 3; i++) await page.mouse.wheel(0, -100);
  }
  await page.screenshot({ path: OUT + '/e2e2-fx.png' });

  await page.click('.top button:has-text("Save")');
  const [dl] = await Promise.all([page.waitForEvent('download'), page.click('text=Download changes (.zip)')]);
  await dl.saveAs(OUT + '/e2e2.zip');
  console.log(errors.length ? 'ERRORS\n' + errors.join('\n') : 'no page errors');
  await browser.close();
})().catch((e) => { console.error(e); process.exit(1); });
