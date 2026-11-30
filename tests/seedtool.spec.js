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
  twoOfThree: '--groups 2-of-3',
  // Two groups (2-of-3 and 3-of-5), both of which are required.
  twoGroups: '--groups 2-of-3 3-of-5 --group-threshold 2',
  // UR types shown in the QR codes, for the seed and for an SSKR share.
  seedUr: /^ur:envelope\//,
  shareUr: /^ur:sskr\//,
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
const SSKR_SHARE = /^tuna next keep( [a-z]{4})+$/;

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

test('runs seedtool when pressing Enter in the input fields', async ({ page }) => {
  await openPage(page);

  await page.fill('#entropy', 'test-entropy');
  await page.press('#entropy', 'Enter');
  await expect(output(page, 'hex')).toHaveText([SEEDTOOL.deterministic.hex]);

  await page.fill('#input', '--count 32');
  await page.press('#input', 'Enter');
  await expect(output(page, 'hex')).toHaveText([HEX_32_BYTES]);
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
  await expect(output(page, 'bip39')).toHaveText([ZERO_SEED.bip39]);
  await expect(output(page, 'sskr')).toHaveText([SSKR_SHARE]);

  // Quotes around the words are optional.
  await run(page, { args: `--in bip39 "${ZERO_SEED.bip39}" --count 16` });
  await expect(output(page, 'hex')).toHaveText([ZERO_SEED.hex]);
});

test('gives the same result for multi-word input with and without quotes', async ({ page }) => {
  const mnemonic = 'shallow negative cover plunge tongue evil orphan already impulse attitude tunnel affair';
  const results = [];
  await openPage(page);

  for (const args of [`--in bip39 ${mnemonic}`, `--in bip39 "${mnemonic}"`, `--in=bip39 '${mnemonic}'`]) {
    // Other entropy in between, so that the output is known to be new.
    await run(page, { entropy: 'other-entropy' });
    await expect(output(page, 'bip39')).not.toHaveText([mnemonic]);

    await run(page, { args });
    await expect(output(page, 'bip39')).toHaveText([mnemonic]);
    await expect(output(page, 'hex')).toHaveText([HEX_16_BYTES]);
    await expect(output(page, 'btw')).toHaveText([/^silk brag kite /]);
    await expect(output(page, 'sskr')).toHaveText([SSKR_SHARE]);
    await expect(qrCodes(page)).toHaveCount(2);
    const result = {};
    for (const format of ['hex', 'btw', 'sskr']) result[format] = await output(page, format).allTextContents();
    result.qr = await qrCodes(page).locator('.qr-text').allTextContents();
    results.push(result);
  }

  expect(results[1]).toEqual(results[0]);
  expect(results[2]).toEqual(results[0]);
});

test('shows a single row for the output format chosen with --out', async ({ page }) => {
  await openPage(page);
  const defaultRows = page.locator('.default-output');
  const customRow = page.locator('#custom-output');
  await expect(defaultRows).toHaveCount(4);
  await expect(customRow).toBeHidden();

  // Minimal Bytewords: two letters for each of the 16 bytes and 4 checksum bytes.
  for (const args of ['--out btwm', '--out=btwm', '-o btwm', '-obtwm']) {
    await run(page, { args });
    await expect(customRow).toBeVisible();
    await expect(page.locator('#label-custom')).toHaveText('btwm');
    await expect(output(page, 'custom')).toHaveText([/^[a-z]{40}$/]);
    await expect(outputBox(page, 'custom')).toHaveClass(OK_BACKGROUND);
    for (const row of await defaultRows.all()) await expect(row).toBeHidden();
    await expect(qrCodes(page)).toHaveCount(0);

    // Without --out, the default rows are back.
    await run(page);
    await expect(customRow).toBeHidden();
    for (const row of await defaultRows.all()) await expect(row).toBeVisible();
    await expect(output(page, 'hex')).toHaveText([SEEDTOOL.deterministic.hex]);
    await expect(qrCodes(page)).toHaveCount(2);
  }

  // Output formats that the page also shows by default work as well.
  await run(page, { args: '--out hex' });
  await expect(page.locator('#label-custom')).toHaveText('hex');
  await expect(output(page, 'custom')).toHaveText([SEEDTOOL.deterministic.hex]);
});

test('shows URs chosen with --out as QR codes', async ({ page }) => {
  await openPage(page);

  await run(page, { args: '--out envelope' });
  await expect(output(page, 'custom')).toHaveText([SEEDTOOL.seedUr]);
  await expect(qrCodes(page).locator('.qr-text')).toHaveText([SEEDTOOL.seedUr]);
  await expect(qrCodes(page).nth(0).locator('.qr img')).toBeVisible();

  await run(page, { args: `--out sskr --sskr-format ur ${SEEDTOOL.twoOfThree}` });
  await expect(output(page, 'custom')).toHaveText([SEEDTOOL.shareUr, SEEDTOOL.shareUr, SEEDTOOL.shareUr]);
  await expect(qrCodes(page).locator('.qr-text')).toHaveText(await output(page, 'custom').allTextContents());

  // SSKR works without specifying groups, like in the default rows.
  await run(page, { args: '--out sskr' });
  await expect(output(page, 'custom')).toHaveText([/^ur:envelope\//]);
  await expect(qrCodes(page)).toHaveCount(1);
});

test('reports errors for an invalid --out format in a single row', async ({ page }) => {
  await openPage(page);
  await run(page, { args: '--out bogus' });

  await expect(page.locator('#label-custom')).toHaveText('bogus');
  await expect(outputBox(page, 'custom')).toHaveClass(ERROR_BACKGROUND);
  await expect(page.locator('#output-custom')).toContainText("invalid value 'bogus'");
  await expect(qrCodes(page)).toHaveCount(0);
});

test('uses the SSKR format chosen with --sskr-format', async ({ page }) => {
  await openPage(page);
  await run(page, { args: `--sskr-format btwm ${SEEDTOOL.twoOfThree}` });

  await expect(output(page, 'sskr')).toHaveText([/^[a-z]+$/, /^[a-z]+$/, /^[a-z]+$/]);
  await expect(output(page, 'hex')).toHaveText([SEEDTOOL.deterministic.hex]);
  for (const format of ['hex', 'btw', 'bip39', 'sskr']) {
    await expect(outputBox(page, format)).toHaveClass(OK_BACKGROUND);
  }
  // Only the seed remains as QR code, because the shares are not URs.
  await expect(qrCodes(page).locator('.qr-text')).toHaveText([SEEDTOOL.seedUr]);
});

test('reports a quote without a matching closing quote', async ({ page }) => {
  await openPage(page);
  await run(page, { args: `--in bip39 "${ZERO_SEED.bip39}` });

  for (const format of ['hex', 'btw', 'bip39', 'sskr']) {
    await expect(outputBox(page, format)).toHaveClass(ERROR_BACKGROUND);
    await expect(page.locator(`#output-${format}`)).toContainText('without a matching closing quote');
  }
  await expect(qrCodes(page)).toHaveCount(0);

  // The message appears in the default rows, also after using --out.
  await run(page, { args: '--out hex' });
  await expect(page.locator('#custom-output')).toBeVisible();
  await run(page, { args: '--out "hex' });
  await expect(page.locator('#custom-output')).toBeHidden();
  await expect(outputBox(page, 'hex')).toHaveClass(ERROR_BACKGROUND);
});

test('offers examples that run when clicked', async ({ page }) => {
  await openPage(page);
  const examples = page.locator('#examples .example');
  await expect(examples.first()).toBeHidden();
  await page.locator('#examples summary').click();

  const count = await examples.count();
  expect(count).toBeGreaterThan(10);
  for (let i = 0; i < count; ++i) {
    const example = examples.nth(i);
    const args = await example.getAttribute('data-arguments');
    await page.fill('#entropy', 'test-entropy');
    await example.click();
    await expect(page.locator('#input')).toHaveValue(args);

    // Every example works: there is output, and no error.
    if (/--out|--help/.test(args)) {
      await expect(page.locator('#custom-output')).toBeVisible();
      await expect(output(page, 'custom')).not.toHaveCount(0);
      await expect(outputBox(page, 'custom')).toHaveClass(OK_BACKGROUND);
    } else {
      await expect(page.locator('#custom-output')).toBeHidden();
      const hex = /--count 32/.test(args) ? HEX_32_BYTES : SEEDTOOL.deterministic.hex;
      await expect(output(page, 'hex')).toHaveText([hex]);
      for (const format of ['hex', 'btw', 'bip39', 'sskr']) {
        await expect(output(page, format)).not.toHaveCount(0);
        await expect(outputBox(page, format)).toHaveClass(OK_BACKGROUND);
      }
    }

    // The examples for existing seeds don't depend on the entropy.
    if (/--in/.test(args)) {
      await run(page, { entropy: 'other-entropy', args });
      await expect(output(page, 'hex')).toHaveText([SEEDTOOL.deterministic.hex]);
    }
  }
});

test('asks before an example replaces arguments that the user typed', async ({ page }) => {
  await openPage(page);
  await page.locator('#examples summary').click();
  const example = page.locator('#examples .example', { hasText: '--count 32' });
  const otherExample = page.locator('#examples .example', { hasText: '--out dice' });
  const dialogs = [];
  let accept = false;
  page.on('dialog', (dialog) => {
    dialogs.push(dialog.message());
    return accept ? dialog.accept() : dialog.dismiss();
  });

  // Declining keeps the arguments.
  await page.fill('#input', '--count 20');
  await example.click();
  expect(dialogs).toHaveLength(1);
  await expect(page.locator('#input')).toHaveValue('--count 20');

  // Accepting replaces them, and runs seedtool.
  accept = true;
  await example.click();
  expect(dialogs).toHaveLength(2);
  await expect(page.locator('#input')).toHaveValue('--count 32');
  await expect(output(page, 'hex')).toHaveText([HEX_32_BYTES]);

  // There is nothing to lose when the field contains an example, or nothing.
  await otherExample.click();
  await expect(page.locator('#input')).toHaveValue('--out dice');
  await page.fill('#input', '');
  await example.click();
  await expect(page.locator('#input')).toHaveValue('--count 32');
  expect(dialogs).toHaveLength(2);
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

test('generates the same SSKR shares for the same entropy', async ({ page }) => {
  await openPage(page);

  await run(page, { args: SEEDTOOL.twoOfThree });
  await expect(output(page, 'sskr')).toHaveCount(3);
  const shares = await output(page, 'sskr').allTextContents();

  await run(page, { entropy: 'other-entropy', args: SEEDTOOL.twoOfThree });
  await expect(output(page, 'sskr')).toHaveCount(3);
  await expect(output(page, 'sskr')).not.toHaveText(shares);

  await run(page, { args: SEEDTOOL.twoOfThree });
  await expect(output(page, 'sskr')).toHaveText(shares);
});

test('recovers a seed from SSKR shares', async ({ page }) => {
  await openPage(page);
  await run(page, { args: SEEDTOOL.twoOfThree });
  await expect(qrCodes(page)).toHaveCount(4);
  const shares = await qrCodes(page).locator('.qr-text').allTextContents();

  // Two of the three shares are enough.
  await run(page, { entropy: 'other-entropy', args: `--in sskr ${shares[1]} ${shares[3]}` });
  await expect(output(page, 'hex')).toHaveText([SEEDTOOL.deterministic.hex]);
  await expect(output(page, 'bip39')).toHaveText([SEEDTOOL.deterministic.bip39]);

  // Shares in Bytewords consist of several words, and need quotes.
  await run(page, { args: SEEDTOOL.twoOfThree });
  await expect(output(page, 'sskr')).toHaveCount(3);
  const wordShares = await output(page, 'sskr').allTextContents();
  await run(page, { entropy: 'other-entropy', args: `--in sskr "${wordShares[0]}" "${wordShares[2]}"` });
  await expect(output(page, 'hex')).toHaveText([SEEDTOOL.deterministic.hex]);

  // One share is not.
  await run(page, { entropy: 'other-entropy', args: `--in sskr ${shares[1]}` });
  await expect(outputBox(page, 'hex')).toHaveClass(ERROR_BACKGROUND);
});

test('recovers a seed from outputs of the previous (C++) seedtool', async ({ page }) => {
  // Outputs of the previous version of this page, for the entropy
  // "test-entropy" and the arguments "--group 2-of-3".
  const bytewordsShares = [
    'tuna acid epic gyro foxy fair able acid able cook list warm kick toil kick task runs swan edge saga easy tent girl jump draw cook girl silk keno',
    'tuna acid epic gyro foxy fair able acid acid gush keep door help axis race zone limp song gala lava hard keys free huts exit puff user warm tomb',
    'tuna acid epic gyro foxy fair able acid also love keys jump figs keno zaps poem stub scar taco frog visa monk hard gush aqua echo guru news noon',
  ];
  const urShares = [
    'ur:crypto-sskr/taadecgofyfraeadaeckltwmkktlkktkrssneesaeyttgljpdwckglskko',
    'ur:crypto-sskr/taadecgofyfraeadadghkpdrhpasrezelpsggalahdksfehsetpfurwmtb',
    'ur:crypto-sskr/taadecgofyfraeadaoleksjpfskozspmsbsrtofgvamkhdghaaeogunsnn',
  ];
  const seedUr = 'ur:crypto-seed/oyadgdzcaxtoglbasbluhdamosmkaxcxweadmwhnzcvoox';
  await openPage(page);

  const inputs = [
    `--in sskr "${bytewordsShares[0]}" "${bytewordsShares[1]}"`,
    `--in sskr "${bytewordsShares[2]}" "${bytewordsShares[0]}"`,
    `--in sskr ${urShares[0]} ${urShares[2]}`,
    // Shares from the text output and from QR codes can be combined.
    `--in sskr "${bytewordsShares[1]}" ${urShares[2]}`,
    `--in seed ${seedUr}`,
    `--in btw ${SEEDTOOL.deterministic.btw}`,
    `--in bip39 ${SEEDTOOL.deterministic.bip39}`,
  ];
  for (const args of inputs) {
    await run(page, { entropy: 'other-entropy' });
    await expect(output(page, 'hex')).not.toHaveText([SEEDTOOL.deterministic.hex]);

    await run(page, { entropy: 'other-entropy', args });
    await expect(output(page, 'hex')).toHaveText([SEEDTOOL.deterministic.hex]);
    await expect(output(page, 'bip39')).toHaveText([SEEDTOOL.deterministic.bip39]);
  }

  // A single share is still not enough.
  await run(page, { entropy: 'other-entropy', args: `--in sskr "${bytewordsShares[0]}"` });
  await expect(outputBox(page, 'hex')).toHaveClass(ERROR_BACKGROUND);
});

test('shows which seedtool it uses', async ({ page }) => {
  await openPage(page);
  const footer = page.locator('#footer');
  await expect(footer).toHaveText(/Powered by\s+seedtool-cli\s+v\d+\.\d+\.\d+/);
  await expect(footer.locator('a')).toHaveAttribute('href', 'https://github.com/BlockchainCommons/seedtool-cli-rust');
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

  // The QR codes contain the same shares as the text output: a share in
  // Bytewords is three words for the CBOR tag, the share, and a four-word
  // checksum. The UR has the same share in minimal Bytewords (the first and
  // last letter of every word), with its own checksum.
  const textShares = await output(page, 'sskr').allTextContents();
  const qrShares = (await qrCodes(page).locator('.qr-text').allTextContents()).slice(1);
  for (let i = 0; i < 3; ++i) {
    const shareWords = textShares[i].split(' ').slice(3, -4);
    const minimal = shareWords.map((word) => word[0] + word[3]).join('');
    expect(qrShares[i].replace('ur:sskr/', '').slice(0, -8)).toBe(minimal);
  }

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

  // The help is shown once, instead of the default rows.
  for (const args of ['--help', '-h', '--out hex --help']) {
    await run(page, { args });
    const help = page.locator('#output-custom');
    await expect(page.locator('#label-custom')).toHaveText('help');
    await expect(help).toContainText('Usage:');
    await expect(help).toContainText('--count');
    await expect(help).toContainText('--deterministic');
    await expect(outputBox(page, 'custom')).toHaveClass(OK_BACKGROUND);
    for (const row of await page.locator('.default-output').all()) await expect(row).toBeHidden();
    await expect(qrCodes(page)).toHaveCount(0);

    await run(page);
    await expect(page.locator('#custom-output')).toBeHidden();
    await expect(output(page, 'hex')).toHaveText([SEEDTOOL.deterministic.hex]);
  }

  await run(page, { args: '--version' });
  await expect(page.locator('#label-custom')).toHaveText('version');
  await expect(output(page, 'custom')).toHaveText([/^seedtool(-cli)? \d+\.\d+\.\d+$/]);
});
