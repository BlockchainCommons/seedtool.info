// End-to-end tests for the seedtool page.
//
// These cover the major functionality: generating a seed on page load,
// deterministic generation from the entropy field, passing arguments to
// seedtool, converting existing seeds, SSKR shares, QR codes and errors.
//
// Run with: npx playwright test
const { test, expect } = require('@playwright/test');

// Things that depend on the seedtool version that is compiled into the page.
const SEEDTOOL = {
  // Arguments for splitting a seed into 3 shares, 2 of which are required.
  twoOfThree: '--group 2-of-3',
  // Two groups (2-of-3 and 3-of-5), both of which are required.
  twoGroups: '--group 2-of-3 --group 3-of-5 --group-threshold 2',
  // UR types shown in the QR codes, for the seed and for an SSKR share.
  seedUr: /^ur:crypto-seed\//,
  shareUr: /^ur:crypto-sskr\//,
  // Output for the entropy "test-entropy" and no other arguments.
  deterministic: {
    hex: 'fd03ce4e0ecb8b5806a7980320ed0194',
    btw: 'zinc apex taco girl beta stub luau hard atom owls monk apex crux wave acid meow monk kite aqua wand',
    bip39: 'wonder bunker near budget reward project box vessel add alter document clarify',
  },
};

// Well-known test vector: the all-zero 128-bit seed. These encodings are
// defined by the BIP-39 and Bytewords standards, independent of seedtool.
const ZERO_SEED = {
  hex: '00000000000000000000000000000000',
  btw: 'able able able able able able able able able able able able able able able able wasp rock gear gyro',
  bip39: 'abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about',
};

const HEX_16_BYTES = /^[0-9a-f]{32}$/;
const HEX_32_BYTES = /^[0-9a-f]{64}$/;
const words = (n) => new RegExp(`^[a-z]+( [a-z]+){${n - 1}}$`);
// An SSKR share in Bytewords: starts with the CBOR tag for SSKR shares.
const SSKR_SHARE = /^tuna acid epic( [a-z]{4})+$/;

const OK_BACKGROUND = /bg-blue-200\/50/;
const ERROR_BACKGROUND = /bg-red-200\/50/;

// The lines that seedtool printed for the given output format.
const output = (page, format) => page.locator(`#output-${format} span`);
// The box around an output, which changes color on errors.
const outputBox = (page, format) => page.locator(`#output-${format}`).locator('..');
const qrCodes = (page) => page.locator('#output-qr .qr-container');

// Opens the page and waits for the seed that is generated automatically.
async function openPage(page) {
  await page.goto('/');
  await expect(output(page, 'hex')).toHaveText([HEX_16_BYTES]);
  await expect(qrCodes(page)).not.toHaveCount(0);
}

// Runs seedtool with the given entropy and arguments.
async function run(page, { entropy = 'test-entropy', args = '' } = {}) {
  await page.fill('#entropy', entropy);
  await page.fill('#input', args);
  await page.click('#lets-go');
}

test.beforeEach(async ({ page }) => {
  // Uncaught exceptions in the page fail the test.
  page.on('pageerror', (error) => { throw error; });
});

test('generates a seed in all formats when the page loads', async ({ page }) => {
  await openPage(page);

  await expect(page.locator('#entropy')).toHaveValue(HEX_32_BYTES);
  await expect(output(page, 'hex')).toHaveText([HEX_16_BYTES]);
  await expect(output(page, 'btw')).toHaveText([words(20)]);
  await expect(output(page, 'bip39')).toHaveText([words(12)]);
  await expect(output(page, 'sskr')).toHaveText([SSKR_SHARE]);
  for (const format of ['hex', 'btw', 'bip39', 'sskr']) {
    await expect(outputBox(page, format)).toHaveClass(OK_BACKGROUND);
  }
});

test('uses fresh entropy on every page load', async ({ page }) => {
  await openPage(page);
  const entropy = await page.locator('#entropy').inputValue();
  const seed = await output(page, 'hex').innerText();

  await page.reload();
  await expect(output(page, 'hex')).toHaveText([HEX_16_BYTES]);
  await expect(page.locator('#entropy')).not.toHaveValue(entropy);
  await expect(output(page, 'hex')).not.toHaveText([seed]);
});

test('derives the seed deterministically from the entropy', async ({ page }) => {
  await openPage(page);

  await run(page, { entropy: 'test-entropy' });
  await expect(output(page, 'hex')).toHaveText([SEEDTOOL.deterministic.hex]);
  await expect(output(page, 'btw')).toHaveText([SEEDTOOL.deterministic.btw]);
  await expect(output(page, 'bip39')).toHaveText([SEEDTOOL.deterministic.bip39]);

  await run(page, { entropy: 'other-entropy' });
  await expect(output(page, 'hex')).toHaveText([HEX_16_BYTES]);
  await expect(output(page, 'hex')).not.toHaveText([SEEDTOOL.deterministic.hex]);

  await run(page, { entropy: 'test-entropy' });
  await expect(output(page, 'hex')).toHaveText([SEEDTOOL.deterministic.hex]);
});

test('passes arguments to seedtool: --count 32 generates a 256-bit seed', async ({ page }) => {
  await openPage(page);
  await run(page, { args: '--count 32' });

  await expect(output(page, 'hex')).toHaveText([HEX_32_BYTES]);
  await expect(output(page, 'btw')).toHaveText([words(36)]);
  await expect(output(page, 'bip39')).toHaveText([words(24)]);
  await expect(output(page, 'sskr')).toHaveText([SSKR_SHARE]);
});

test('converts an existing hex seed', async ({ page }) => {
  await openPage(page);
  await run(page, { args: `--in hex ${ZERO_SEED.hex}` });

  await expect(output(page, 'hex')).toHaveText([ZERO_SEED.hex]);
  await expect(output(page, 'btw')).toHaveText([ZERO_SEED.btw]);
  await expect(output(page, 'bip39')).toHaveText([ZERO_SEED.bip39]);
  await expect(output(page, 'sskr')).toHaveText([SSKR_SHARE]);
});

test('recovers a seed from BIP-39 words', async ({ page }) => {
  await openPage(page);
  await run(page, { args: `--in bip39 ${ZERO_SEED.bip39}` });

  await expect(output(page, 'hex')).toHaveText([ZERO_SEED.hex]);
  await expect(output(page, 'btw')).toHaveText([ZERO_SEED.btw]);
});

test('splits the seed into SSKR shares', async ({ page }) => {
  await openPage(page);
  await run(page, { args: SEEDTOOL.twoOfThree });

  await expect(output(page, 'sskr')).toHaveText([SSKR_SHARE, SSKR_SHARE, SSKR_SHARE]);
  const shares = await output(page, 'sskr').allTextContents();
  expect(new Set(shares).size).toBe(3);

  // The group option only applies to SSKR; the other formats are unaffected.
  await expect(output(page, 'hex')).toHaveText([SEEDTOOL.deterministic.hex]);
  await expect(output(page, 'bip39')).toHaveText([SEEDTOOL.deterministic.bip39]);
});

test('splits the seed into multiple SSKR groups', async ({ page }) => {
  await openPage(page);
  await run(page, { args: SEEDTOOL.twoGroups });

  await expect(output(page, 'sskr')).toHaveCount(8);
  for (const share of await output(page, 'sskr').allTextContents()) {
    expect(share).toMatch(SSKR_SHARE);
  }
});

test('shows the seed and its SSKR shares as QR codes', async ({ page }) => {
  await openPage(page);
  await run(page, { args: SEEDTOOL.twoOfThree });

  // One QR code for the seed, and one for each of the three shares.
  await expect(qrCodes(page)).toHaveCount(4);
  await expect(qrCodes(page).locator('.qr-text')).toHaveText(
    [SEEDTOOL.seedUr, SEEDTOOL.shareUr, SEEDTOOL.shareUr, SEEDTOOL.shareUr]);

  // Only the first QR code is visible at first.
  await expect(qrCodes(page).nth(0)).toBeVisible();
  await expect(qrCodes(page).nth(0).locator('.qr img')).toBeVisible();
  await expect(qrCodes(page).nth(1)).toBeHidden();

  // The buttons step through the QR codes.
  const previous = page.locator('#output-qr button', { hasText: '<' });
  const next = page.locator('#output-qr button', { hasText: '>' });
  await expect(previous).toHaveClass(/cursor-not-allowed/);
  await expect(next).not.toHaveClass(/cursor-not-allowed/);

  await next.click();
  await expect(qrCodes(page).nth(0)).toBeHidden();
  await expect(qrCodes(page).nth(1)).toBeVisible();
  await expect(previous).not.toHaveClass(/cursor-not-allowed/);

  await next.click();
  await next.click();
  await expect(qrCodes(page).nth(3)).toBeVisible();
  await expect(next).toHaveClass(/cursor-not-allowed/);

  await previous.click();
  await expect(qrCodes(page).nth(2)).toBeVisible();
  await expect(qrCodes(page).nth(3)).toBeHidden();
});

test('shows the same seed in the QR code for the same entropy', async ({ page }) => {
  await openPage(page);

  await run(page);
  await expect(qrCodes(page)).toHaveCount(2);
  const seedUr = await qrCodes(page).nth(0).locator('.qr-text').innerText();
  expect(seedUr).toMatch(SEEDTOOL.seedUr);

  await run(page, { entropy: 'other-entropy' });
  await expect(qrCodes(page).nth(0).locator('.qr-text')).not.toHaveText(seedUr);

  await run(page);
  await expect(qrCodes(page).nth(0).locator('.qr-text')).toHaveText(seedUr);
});

test('reports errors for invalid arguments, and recovers afterwards', async ({ page }) => {
  await openPage(page);
  await run(page, { args: '--bogus' });

  for (const format of ['hex', 'btw', 'bip39', 'sskr']) {
    await expect(outputBox(page, format)).toHaveClass(ERROR_BACKGROUND);
    await expect(page.locator(`#output-${format}`)).toContainText('--bogus');
  }
  await expect(qrCodes(page)).toHaveCount(0);

  await run(page);
  for (const format of ['hex', 'btw', 'bip39', 'sskr']) {
    await expect(outputBox(page, format)).toHaveClass(OK_BACKGROUND);
  }
  await expect(output(page, 'hex')).toHaveText([SEEDTOOL.deterministic.hex]);
  await expect(qrCodes(page)).toHaveCount(2);
});

test('shows the seedtool documentation for --help', async ({ page }) => {
  await openPage(page);
  await run(page, { args: '--help' });

  const help = page.locator('#output-hex');
  await expect(help).toContainText('Usage:');
  await expect(help).toContainText('--count');
  await expect(help).toContainText('--deterministic');
  await expect(outputBox(page, 'hex')).toHaveClass(OK_BACKGROUND);
});
