import process from 'node:process';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fileURLToPath, URL } from 'node:url';
import { resolveConfig } from 'vite';

// Parallel test files must not share a pre-bundle cache: with an empty cache (every CI run) some of them hung.
const root = fileURLToPath(new URL('..', import.meta.url));
const include = async () => (await resolveConfig({ root, configFile: `${root}/vite.config.js`, logLevel: 'error' }, 'serve')).optimizeDeps;

test('tests pre-bundle nothing, while the dev server keeps its own pre-bundling', async () => {
  const inTests = await include();
  assert.deepEqual([inTests.include, inTests.noDiscovery], [[], true]);
  const context = process.env.NODE_TEST_CONTEXT;
  delete process.env.NODE_TEST_CONTEXT;
  try {
    const dev = await include();
    assert.ok(dev.include.includes('react')); assert.notEqual(dev.noDiscovery, true);
  } finally { process.env.NODE_TEST_CONTEXT = context; }
});
