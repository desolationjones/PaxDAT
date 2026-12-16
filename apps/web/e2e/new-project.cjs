// Build a test project through the PaxDAT UI and save it as a zip.
// Usage: start the dev server (npm run dev), then
//   PAXDAT_URL=http://127.0.0.1:5173/ OUT=/some/dir node apps/web/e2e/new-project.cjs
// Needs playwright-core and its Firefox (npx playwright-core install firefox).
// The zip it saves can go onto the emulator's card with emu/scripts/card-put.sh,
// for the device round-trip in docs/DEVICE_TESTS.md.
const { firefox } = require('playwright-core');
const OUT = process.env.OUT || require('node:os').tmpdir();
const URL = process.env.PAXDAT_URL || 'http://127.0.0.1:5173/';
const enc = (page, label, nth = 0) => page.locator(`.enc:has(.enc-label:text-is("${label}"))`).nth(nth);
const pick = async (page, label, option, nth = 0) => {
  await enc(page, label, nth).click();
  await page.locator(`.enc-pop button:text-is("${option}")`).click();
};
const type = async (page, label, value, nth = 0) => {
  await enc(page, label, nth).click();
  await page.locator('.enc-pop input').fill(String(value));
  await page.locator('.enc-pop input').press('Enter');
};
const mode = (page, m) => page.click(`.modes button:text-is("${m}")`);
(async () => {
  const browser = await firefox.launch();
  const page = await browser.newPage({ viewport: { width: 1500, height: 1000 }, acceptDownloads: true });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  page.on('dialog', (d) => d.accept());
  await page.goto(URL);
  await page.click('text=Start a new project');

  // PROJECT: name, tempo, scale, AUTO.LOAD
  await mode(page, 'PROJECT');
  await page.fill('.row input.mono', 'PAXDAT TEST');
  await type(page, 'TEMPO', 985);
  await pick(page, 'KEY', 'D');
  await page.check('text=Load this project at start-up (AUTO.LOAD)');

  // TRACK 1: output MIDI B ch 3, length 32, name LEAD
  await page.click('.trk >> nth=0');
  await mode(page, 'TRACK');
  await pick(page, 'OUTPUT', 'MIDI B');
  await enc(page, 'CHANNEL').hover();
  await page.mouse.wheel(0, -100);
  await page.mouse.wheel(0, -100);
  await type(page, 'LENGTH', 32);
  await page.click('.tabs button:text-is("2ND · TRACK")');
  await page.fill('.enc.text input', 'LEAD');
  await page.click('.tabs button:text-is("LIVE · NEW NOTES")');
  await pick(page, 'PLAY', 'HOLD');

  // TRACK 3: CV/GATE 1; TRACK 4: GATE 2, input CV/GATE
  for (const [t, out] of [[2, 'CV/GATE 1'], [3, 'GATE 2']]) {
    await page.click(`.trk >> nth=${t}`);
    await page.click('.tabs button:text-is("SETTINGS")');
    await pick(page, 'OUTPUT', out);
  }
  await pick(page, 'INPUT', 'CV/GATE');

  // STEP: Track 1, notes C5 @1, E5 @5 (chance 50), G5 @9 (2 steps, Math FILL), D6 @17
  await page.click('.trk >> nth=0');
  await mode(page, 'STEP');
  const grid = page.locator('svg.grid');
  const y = (p) => (127 - p) * 14 + 7;
  const x = (step) => step * 32 + 6;
  for (const [step, p] of [[0, 60], [4, 64], [8, 67], [16, 74]]) {
    await grid.click({ position: { x: x(step), y: y(p) } });
  }
  await page.locator('.roll').press('Escape');
  await grid.click({ position: { x: x(4) + 4, y: y(64) } }); // select E5
  await type(page, 'CHANCE', 50);
  await grid.click({ position: { x: x(8) + 4, y: y(67) } }); // select G5
  await type(page, 'LENGTH', 96);
  await pick(page, 'MATH', 'FILL');
  await page.screenshot({ path: OUT + '/e2e-step.png' });

  // AUTOM: Track 1, CC 74 lane, points
  await mode(page, 'AUTOM');
  await page.fill('.add-lane input', '74');
  await page.click('text=Add CC lane');
  const a = page.locator('.autom svg');
  for (const [step, v] of [[0, 20], [4, 64], [8, 110], [12, 40]]) {
    await a.click({ position: { x: step * 32 + 1, y: 260 - (v / 127) * 260 } });
  }
  await page.screenshot({ path: OUT + '/e2e-autom.png' });

  // SONG: two sections, a song of both
  await mode(page, 'SONG');
  await page.click('text=Add section');
  await page.click('text=Add section');
  await page.locator('.sections tbody tr >> nth=1').locator('select >> nth=0').selectOption('1');
  await page.click('text=Add to song');
  await page.click('text=Add to song');
  await page.locator('.song tbody tr >> nth=1').locator('select').selectOption({ index: 1 });
  await page.screenshot({ path: OUT + '/e2e-song.png' });

  // SAVE
  await page.click('.top button:has-text("Save")');
  await page.screenshot({ path: OUT + '/e2e-save.png' });
  const [dl] = await Promise.all([page.waitForEvent('download'), page.click('text=Download changes (.zip)')]);
  await dl.saveAs(OUT + '/e2e.zip');
  console.log('saved', await dl.suggestedFilename());
  console.log(errors.length ? 'ERRORS\n' + errors.join('\n') : 'no page errors');
  await browser.close();
})().catch((e) => { console.error(e); process.exit(1); });
