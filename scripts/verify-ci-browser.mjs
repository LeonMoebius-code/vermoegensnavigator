import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { chromium } from '@playwright/test';

const require = createRequire(import.meta.url);
const version = require('../package-lock.json').packages['node_modules/@playwright/test'].version;
assert.equal(require('@playwright/test/package.json').version, version, 'Wrong Playwright package version');
assert.equal(require('playwright-core/package.json').version, version, 'Wrong Playwright core version');

const core = dirname(require.resolve('playwright-core/package.json'));
const { browsers } = require(join(core, 'browsers.json'));
const expected = browsers.find(browser => browser.name === 'chromium-headless-shell');
assert.ok(expected?.browserVersion, 'Missing locked Chromium browser version');

const browser = await chromium.launch();
try {
  assert.equal(browser.version(), expected.browserVersion, 'Wrong installed Chromium version');
  console.log('Verified Playwright ' + version + ' and Chromium ' + browser.version() + ' from the pinned environment.');
} finally {
  await browser.close();
}
