import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import {
  PURPOSE_MAX_BYTES,
  clamp,
  clampIntPositive,
  clampNumber,
  computeServerByteWidthScaling,
  escapeXml
} from '../src/utils/sharedHelpers.ts';
import { ALLOWED_YOUTUBE_ORIGINS } from '../src/utils/youtube.ts';
import { createEscapeKeyHandler } from '../src/utils/escapeKeyHandler.ts';
import { createLogger } from '../server/utils/logger.ts';
import { createClientLogger } from '../src/utils/clientLogger.ts';

test('sharedHelpers provides consistent escapeXml, clamping, and scaling utilities', () => {
  assert.equal(escapeXml(`<a b="c" d='e'>&`), '&lt;a b=&quot;c&quot; d=&apos;e&apos;&gt;&amp;');
  assert.equal(clamp(150, 0, 100), 100);
  assert.equal(clamp(-5, 0, 100), 0);
  assert.equal(clampNumber('bad', 10, 50, 25), 25);
  assert.equal(clampNumber(99, 10, 50, 25), 50);
  assert.equal(clampIntPositive(0, 1, 100, 42), 42);
  assert.equal(clampIntPositive(12.9, 1, 100, 42), 12);
  assert.ok(PURPOSE_MAX_BYTES.avatar > 0 && PURPOSE_MAX_BYTES.wall > PURPOSE_MAX_BYTES.avatar);

  const baseline = computeServerByteWidthScaling(90);
  assert.equal(baseline.level, 90);
  assert.equal(baseline.byteScale, 1);
  assert.equal(baseline.widthScale, 1);
});

test('ALLOWED_YOUTUBE_ORIGINS strictly matches official YouTube origins', () => {
  assert.equal(ALLOWED_YOUTUBE_ORIGINS.has('https://www.youtube.com'), true);
  assert.equal(ALLOWED_YOUTUBE_ORIGINS.has('https://www.youtube-nocookie.com'), true);
  assert.equal(ALLOWED_YOUTUBE_ORIGINS.has('https://evil-youtube.com'), false);
  assert.equal(ALLOWED_YOUTUBE_ORIGINS.has('https://youtube.com.attacker.test'), false);
});

test('createEscapeKeyHandler closes only when open and Escape is pressed', () => {
  let open = false;
  let closedCount = 0;
  const handler = createEscapeKeyHandler(
    () => open,
    () => {
      closedCount++;
    }
  );
  handler({ key: 'Escape' } as KeyboardEvent);
  assert.equal(closedCount, 0);
  open = true;
  handler({ key: 'Enter' } as KeyboardEvent);
  assert.equal(closedCount, 0);
  handler({ key: 'Escape' } as KeyboardEvent);
  assert.equal(closedCount, 1);
});

test('structured logger respects LOG_LEVEL and LOG_FORMAT=json', () => {
  const prevLevel = process.env.LOG_LEVEL;
  const prevFormat = process.env.LOG_FORMAT;
  const origLog = console.log;
  const origWarn = console.warn;
  const captured: string[] = [];
  console.log = (...args: unknown[]) => captured.push(args.join(' '));
  console.warn = (...args: unknown[]) => captured.push(args.join(' '));

  try {
    process.env.LOG_LEVEL = 'warn';
    process.env.LOG_FORMAT = 'json';
    const log = createLogger('unit-test');
    log.info('should-be-filtered');
    log.warn('visible-warning');
    assert.equal(captured.length, 1);
    const parsed = JSON.parse(captured[0]);
    assert.equal(parsed.level, 'warn');
    assert.equal(parsed.scope, 'unit-test');
    assert.equal(parsed.msg, 'visible-warning');
  } finally {
    console.log = origLog;
    console.warn = origWarn;
    if (prevLevel === undefined) delete process.env.LOG_LEVEL;
    else process.env.LOG_LEVEL = prevLevel;
    if (prevFormat === undefined) delete process.env.LOG_FORMAT;
    else process.env.LOG_FORMAT = prevFormat;
  }
});

test('security and config hardening invariants hold across metadata, manifests, env, and SW', () => {
  const root = process.cwd();
  const metadata = JSON.parse(fs.readFileSync(path.join(root, 'metadata.json'), 'utf8'));
  const indexHtml = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
  const titleMatch = indexHtml.match(/<title>([^<]+)<\/title>/i);
  const descMatch = indexHtml.match(/<meta\s+name="description"\s+content="([^"]+)"\s*\/>/i);
  assert.ok(titleMatch && metadata.name === titleMatch[1].trim());
  assert.ok(descMatch && metadata.description === descMatch[1].trim());
  assert.ok(metadata.name.includes('شات حسان برو'));
  assert.ok(!/Remix/i.test(metadata.name));
  assert.ok(metadata.majorCapabilities.includes('MAJOR_CAPABILITY_SERVER_SIDE_GEMINI_API'));

  const envExample = fs.readFileSync(path.join(root, '.env.example'), 'utf8');
  assert.ok(!/^VITE_TURN_/m.test(envExample), '.env.example must not expose VITE_TURN_* variables');
  assert.ok(/^TURN_SERVER_URL=/m.test(envExample));

  const adminHtml = fs.readFileSync(path.join(root, 'admin.html'), 'utf8');
  assert.ok(adminHtml.includes('/admin.webmanifest'));
  const adminManifest = JSON.parse(fs.readFileSync(path.join(root, 'public/admin.webmanifest'), 'utf8'));
  assert.equal(adminManifest.start_url, '/admin.html');
  assert.equal(adminManifest.theme_color, '#ffffff');
  assert.deepEqual(adminManifest.icons, []);

  const swSource = fs.readFileSync(path.join(root, 'public/sw.js'), 'utf8');
  assert.ok(swSource.includes('res.status !== 200'));
  assert.ok(!swSource.includes('cache.addAll(['));
});

test('clientLogger suppresses noisy logs outside dev mode while preserving scoped error logs', () => {
  const origWarn = console.warn;
  const origError = console.error;
  const origInfo = console.info;
  const origDebug = console.debug;
  const warned: string[] = [];
  const errored: string[] = [];
  console.warn = (...args: unknown[]) => warned.push(args.join(' '));
  console.info = (...args: unknown[]) => warned.push(args.join(' '));
  console.debug = (...args: unknown[]) => warned.push(args.join(' '));
  console.error = (...args: unknown[]) => errored.push(args.join(' '));

  try {
    const clog = createClientLogger('audio-mesh');
    clog.debug('quiet-debug');
    clog.info('quiet-info');
    clog.warn('quiet-warn');
    clog.error('fatal-err');
    assert.equal(warned.length, 0);
    assert.equal(errored.length, 1);
    assert.equal(errored[0], '[audio-mesh] fatal-err');
  } finally {
    console.warn = origWarn;
    console.error = origError;
    console.info = origInfo;
    console.debug = origDebug;
  }
});
