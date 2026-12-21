import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import net from 'node:net';
import crypto from 'node:crypto';
import { spawn, type ChildProcess } from 'node:child_process';
import sharp from 'sharp';
import { io as createSocketClient, type Socket } from 'socket.io-client';
import {
  DEFAULT_APP_ICON_URL,
  applyLiveDocumentAppIcon,
  computeAppIconCacheVersion,
  getActivePwaIconUrl,
  isCustomAppIconUrl,
  isSvgAppIconUrl,
  resolveHeadIconLinks
} from '../src/utils/appIconSync.ts';
import {
  DEFAULT_APP_ICON,
  DEFAULT_EMBLEMS_CONFIG,
  createAppIconSvg
} from '../src/utils/emblemsSystem.ts';
import {
  dehydrateEmblemsConfigForIdb,
  rehydrateEmblemsConfigFromIdb
} from '../src/utils/clientDeltaCache.ts';
import {
  buildDynamicManifestJson,
  clearAppIconRenderCache,
  renderAppIconVariant
} from '../server/media/appIconBuilder.ts';

function getFreePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.unref();
    srv.on('error', reject);
    srv.listen(0, '127.0.0.1', () => {
      const addr = srv.address();
      const port = typeof addr === 'object' && addr ? addr.port : 0;
      srv.close((err) => (err ? reject(err) : resolve(port)));
    });
  });
}

async function waitForServerReady(baseUrl: string, child: ChildProcess, timeoutMs = 25000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (child.exitCode !== null) {
      throw new Error(`Test server exited prematurely with code ${child.exitCode}`);
    }
    try {
      const res = await fetch(`${baseUrl}/health`);
      if (res.status === 200) return;
    } catch {
      // Server still booting
    }
    await new Promise((r) => setTimeout(r, 150));
  }
  throw new Error(`Timed out waiting for ${baseUrl}/health`);
}

function waitForEvent<T = Record<string, unknown>>(
  socket: Socket,
  event: string,
  predicate: (payload: T) => boolean = () => true,
  timeoutMs = 8000
): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      socket.off(event, handler);
      reject(new Error(`Timed out waiting for socket event "${event}"`));
    }, timeoutMs);
    timer.unref?.();

    const handler = (payload: T) => {
      try {
        if (!predicate(payload)) return;
        clearTimeout(timer);
        socket.off(event, handler);
        resolve(payload);
      } catch (err) {
        clearTimeout(timer);
        socket.off(event, handler);
        reject(err);
      }
    };
    socket.on(event, handler);
  });
}

let serverProcess: ChildProcess | null = null;
let tempRoot = '';

async function stopTempServer(): Promise<void> {
  if (serverProcess && serverProcess.exitCode === null) {
    serverProcess.kill('SIGTERM');
    await new Promise<void>((resolve) => {
      const timer = setTimeout(() => {
        if (serverProcess && serverProcess.exitCode === null) {
          serverProcess.kill('SIGKILL');
        }
        resolve();
      }, 4000);
      timer.unref?.();
      serverProcess?.once('exit', () => {
        clearTimeout(timer);
        resolve();
      });
    });
  }
  serverProcess = null;
  if (tempRoot) {
    fs.rmSync(tempRoot, { recursive: true, force: true });
    tempRoot = '';
  }
}

after(async () => {
  await stopTempServer();
});

test('appIconSync pure helpers, IDB dehydration, and sharp variant builder', async () => {
  assert.equal(isCustomAppIconUrl(undefined), false);
  assert.equal(isCustomAppIconUrl(DEFAULT_APP_ICON_URL), false);
  assert.equal(isCustomAppIconUrl('/pwa-192x192.png'), false);
  assert.equal(isCustomAppIconUrl('https://cdn.example.com/icon.png'), true);

  assert.equal(isSvgAppIconUrl('data:image/svg+xml;utf8,<svg></svg>'), true);
  assert.equal(isSvgAppIconUrl('/uploads/logo.svg?t=123'), true);
  assert.equal(isSvgAppIconUrl('/uploads/logo.png'), false);

  const defaultLinks = resolveHeadIconLinks(DEFAULT_APP_ICON);
  assert.equal(defaultLinks.iconHref, '/favicon.svg');
  assert.equal(defaultLinks.appleTouchHref, '/apple-touch-icon.png');
  assert.equal(defaultLinks.manifestHref, '/manifest.webmanifest');
  assert.equal(defaultLinks.version, '');

  const customPngUrl = 'https://cdn.example.com/app-logo.png';
  const ver = computeAppIconCacheVersion(customPngUrl);
  assert.match(ver, /^[0-9a-f]{8}$/);
  const customLinks = resolveHeadIconLinks(customPngUrl);
  assert.equal(customLinks.iconHref, `/pwa-192x192.png?v=${ver}`);
  assert.equal(customLinks.iconType, 'image/png');
  assert.equal(customLinks.appleTouchHref, `/apple-touch-icon.png?v=${ver}`);
  assert.equal(customLinks.manifestHref, `/manifest.webmanifest?v=${ver}`);

  const svgPreset = createAppIconSvg('👑', '#312e81', '#0f172a', '#fbbf24');
  const svgLinks = resolveHeadIconLinks(svgPreset);
  assert.equal(svgLinks.iconType, 'image/svg+xml');
  assert.ok(svgLinks.iconHref.startsWith('/favicon.svg?v='));

  applyLiveDocumentAppIcon(customPngUrl, ver);
  assert.equal(getActivePwaIconUrl('192'), `/pwa-192x192.png?v=${ver}`);
  assert.equal(getActivePwaIconUrl('512'), `/pwa-512x512.png?v=${ver}`);
  applyLiveDocumentAppIcon(DEFAULT_APP_ICON);
  assert.equal(getActivePwaIconUrl('192'), '/pwa-192x192.png');
  assert.equal(getActivePwaIconUrl('512'), '/pwa-512x512.png');

  const dehydratedDefault = dehydrateEmblemsConfigForIdb(DEFAULT_EMBLEMS_CONFIG);
  assert.equal(dehydratedDefault?.defaultAppIcon, true);
  assert.equal(dehydratedDefault?.appIconUrl, undefined);
  const rehydratedDefault = rehydrateEmblemsConfigFromIdb(dehydratedDefault);
  assert.equal(rehydratedDefault?.appIconUrl, DEFAULT_APP_ICON);

  const dehydratedCustom = dehydrateEmblemsConfigForIdb({
    ...DEFAULT_EMBLEMS_CONFIG,
    appIconUrl: customPngUrl
  });
  assert.equal(dehydratedCustom?.defaultAppIcon, undefined);
  assert.equal(dehydratedCustom?.appIconUrl, customPngUrl);
  const rehydratedCustom = rehydrateEmblemsConfigFromIdb(dehydratedCustom);
  assert.equal(rehydratedCustom?.appIconUrl, customPngUrl);

  const manifest = buildDynamicManifestJson(
    {
      name: 'شات حسان برو',
      icons: [{ src: '/pwa-192x192.png', sizes: '192x192', type: 'image/png' }],
      shortcuts: [{ name: 'المنتدى', url: '/?section=wall', icons: [{ src: '/pwa-192x192.png', sizes: '192x192' }] }]
    },
    customPngUrl,
    ver
  );
  const icons = manifest.icons as Array<{ src: string; sizes: string; purpose?: string }>;
  assert.equal(icons.length, 3);
  assert.equal(icons[0].src, `/pwa-192x192.png?v=${ver}`);
  assert.equal(icons[1].src, `/pwa-512x512.png?v=${ver}`);
  assert.equal(icons[2].src, `/pwa-maskable-512x512.png?v=${ver}`);
  assert.equal(icons[2].purpose, 'maskable');

  // Test sharp rasterization & SSRF/traversal guards
  clearAppIconRenderCache();
  const samplePng = await sharp({
    create: { width: 64, height: 64, channels: 4, background: { r: 245, g: 158, b: 11, alpha: 1 } }
  })
    .png()
    .toBuffer();
  const samplePngUri = `data:image/png;base64,${samplePng.toString('base64')}`;

  const v192 = await renderAppIconVariant(samplePngUri, '192', os.tmpdir());
  assert.ok(v192 && v192.contentType === 'image/png');
  const meta192 = await sharp(v192.buffer).metadata();
  assert.equal(meta192.width, 192);
  assert.equal(meta192.height, 192);

  const v512 = await renderAppIconVariant(samplePngUri, '512', os.tmpdir());
  assert.ok(v512 && v512.contentType === 'image/png');
  const meta512 = await sharp(v512.buffer).metadata();
  assert.equal(meta512.width, 512);
  assert.equal(meta512.height, 512);

  const vMaskable = await renderAppIconVariant(samplePngUri, 'maskable', os.tmpdir());
  assert.ok(vMaskable && vMaskable.contentType === 'image/png');
  const metaMaskable = await sharp(vMaskable.buffer).metadata();
  assert.equal(metaMaskable.width, 512);
  assert.equal(metaMaskable.height, 512);

  const vApple = await renderAppIconVariant(samplePngUri, 'apple', os.tmpdir());
  assert.ok(vApple && vApple.contentType === 'image/png');
  const metaApple = await sharp(vApple.buffer).metadata();
  assert.equal(metaApple.width, 180);
  assert.equal(metaApple.height, 180);

  const vSvgFavicon = await renderAppIconVariant(svgPreset, 'favicon', os.tmpdir());
  assert.ok(vSvgFavicon && vSvgFavicon.contentType.includes('image/svg+xml'));
  assert.ok(vSvgFavicon.buffer.toString('utf8').includes('<svg'));

  // Security: block private network SSRF and path traversal
  assert.equal(await renderAppIconVariant('http://127.0.0.1:8080/secret.png', '192', os.tmpdir()), null);
  assert.equal(await renderAppIconVariant('http://169.254.169.254/latest/meta-data', '192', os.tmpdir()), null);
  assert.equal(await renderAppIconVariant('/uploads/../../etc/passwd', '192', os.tmpdir()), null);
});

test('Live server serves dynamic PWA icons, manifest, and HTML head links when admin updates app_icon', async () => {
  const port = await getFreePort();
  tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'chathassan-app-icon-e2e-'));
  const dataDir = path.join(tempRoot, 'data');
  const uploadsDir = path.join(tempRoot, 'uploads');
  const backupsDir = path.join(tempRoot, 'backups');
  fs.mkdirSync(dataDir, { recursive: true });
  fs.mkdirSync(uploadsDir, { recursive: true });
  fs.mkdirSync(backupsDir, { recursive: true });

  const tsxCli = path.resolve(process.cwd(), 'node_modules/tsx/dist/cli.mjs');
  serverProcess = spawn(process.execPath, [tsxCli, 'server.ts'], {
    cwd: process.cwd(),
    env: {
      ...process.env,
      PORT: String(port),
      HOST: '127.0.0.1',
      DISABLE_HMR: 'true',
      NODE_ENV: 'development',
      DATA_DIR: dataDir,
      UPLOADS_DIR: uploadsDir,
      BACKUPS_DIR: backupsDir,
      ALLOW_EPHEMERAL_LOCAL_FALLBACK: 'true',
      SESSION_SECRET: crypto.randomBytes(32).toString('hex')
    },
    stdio: ['ignore', 'pipe', 'pipe']
  });

  const baseUrl = `http://127.0.0.1:${port}`;
  await waitForServerReady(baseUrl, serverProcess);

  // 1. Default state serves static default manifest & favicon
  const defaultManifestRes = await fetch(`${baseUrl}/manifest.webmanifest`);
  assert.equal(defaultManifestRes.status, 200);
  const defaultManifest = (await defaultManifestRes.json()) as { icons: Array<{ src: string }> };
  assert.ok(defaultManifest.icons.some((i) => i.src === '/pwa-192x192.png'));

  const defaultHtml = await (await fetch(`${baseUrl}/`)).text();
  assert.ok(defaultHtml.includes('<link rel="icon" type="image/svg+xml" href="/favicon.svg"'));
  assert.ok(defaultHtml.includes('<link rel="manifest" href="/manifest.webmanifest"'));

  // 2. Claim admin & connect supreme admin socket
  const adminPassword = 'AppIconAdminPass!2026';
  const claimRes = await fetch(`${baseUrl}/api/auth/claim-admin`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Requested-With': 'XMLHttpRequest'
    },
    body: JSON.stringify({ password: adminPassword })
  });
  assert.equal(claimRes.status, 200);

  const socket = createSocketClient(baseUrl, {
    transports: ['websocket'],
    reconnection: false,
    forceNew: true
  });
  await new Promise<void>((resolve, reject) => {
    socket.once('connect', () => resolve());
    socket.once('connect_error', reject);
  });

  const loginDone = Promise.race([
    waitForEvent<{ user: { username: string; role: string } }>(socket, 'loginSuccess'),
    waitForEvent<string>(socket, 'loginError').then((errMsg) => {
      throw new Error(`loginError: ${errMsg}`);
    })
  ]);
  socket.emit('joinRoom', {
    username: 'admin',
    loginType: 'member',
    password: adminPassword,
    deviceFingerprint: 'app_icon_test_device_1',
    room: 'الغرفة العامة'
  });
  await loginDone;

  // 3. Emit updateFalconAssets with custom PNG icon
  const customPng = await sharp({
    create: { width: 128, height: 128, channels: 4, background: { r: 16, g: 185, b: 129, alpha: 1 } }
  })
    .png()
    .toBuffer();
  const customPngUri = `data:image/png;base64,${customPng.toString('base64')}`;

  const updatedEventPromise = waitForEvent<{ appIconUrl?: string; appIconVersion?: string }>(
    socket,
    'falconAssetsUpdated',
    (payload) => Boolean(payload.appIconUrl && payload.appIconUrl !== DEFAULT_APP_ICON)
  );
  socket.emit('updateFalconAssets', { appIconUrl: customPngUri });
  const updatedPayload = await updatedEventPromise;
  assert.ok(updatedPayload.appIconUrl && updatedPayload.appIconUrl.startsWith('/uploads/'));
  assert.ok(updatedPayload.appIconVersion && /^[0-9a-f]{8}$/.test(updatedPayload.appIconVersion));

  const ver = updatedPayload.appIconVersion!;

  // 4. Verify dynamic manifest, PNG endpoints, and SSR HTML <head>
  const dynManifestRes = await fetch(`${baseUrl}/manifest.webmanifest`);
  assert.equal(dynManifestRes.status, 200);
  const dynManifest = (await dynManifestRes.json()) as {
    icons: Array<{ src: string; sizes: string; purpose?: string }>;
    shortcuts: Array<{ icons: Array<{ src: string }> }>;
  };
  assert.equal(dynManifest.icons[0].src, `/pwa-192x192.png?v=${ver}`);
  assert.equal(dynManifest.icons[1].src, `/pwa-512x512.png?v=${ver}`);
  assert.equal(dynManifest.icons[2].src, `/pwa-maskable-512x512.png?v=${ver}`);
  assert.equal(dynManifest.shortcuts[0].icons[0].src, `/pwa-192x192.png?v=${ver}`);

  const pwa192Res = await fetch(`${baseUrl}/pwa-192x192.png?v=${ver}`);
  assert.equal(pwa192Res.status, 200);
  assert.ok((pwa192Res.headers.get('content-type') || '').includes('image/png'));
  const pwa192Meta = await sharp(Buffer.from(await pwa192Res.arrayBuffer())).metadata();
  assert.equal(pwa192Meta.width, 192);
  assert.equal(pwa192Meta.height, 192);

  const appleRes = await fetch(`${baseUrl}/apple-touch-icon.png?v=${ver}`);
  assert.equal(appleRes.status, 200);
  const appleMeta = await sharp(Buffer.from(await appleRes.arrayBuffer())).metadata();
  assert.equal(appleMeta.width, 180);
  assert.equal(appleMeta.height, 180);

  const maskableRes = await fetch(`${baseUrl}/pwa-maskable-512x512.png?v=${ver}`);
  assert.equal(maskableRes.status, 200);
  const maskableMeta = await sharp(Buffer.from(await maskableRes.arrayBuffer())).metadata();
  assert.equal(maskableMeta.width, 512);
  assert.equal(maskableMeta.height, 512);

  const customHtml = await (await fetch(`${baseUrl}/`)).text();
  assert.ok(customHtml.includes(`<link rel="icon" type="image/png" href="/pwa-192x192.png?v=${ver}"`));
  assert.ok(customHtml.includes(`<link rel="apple-touch-icon" href="/apple-touch-icon.png?v=${ver}"`));
  assert.ok(customHtml.includes(`<link rel="manifest" href="/manifest.webmanifest?v=${ver}"`));

  const adminHtml = await (await fetch(`${baseUrl}/admin`)).text();
  assert.ok(adminHtml.includes(`<link rel="icon" type="image/png" href="/pwa-192x192.png?v=${ver}"`));
  const adminBootMatch = adminHtml.match(/<script id="__chathassan_boot__" type="application\/json">([\s\S]*?)<\/script>/);
  assert.ok(adminBootMatch);
  const parsedAdminBoot = JSON.parse(adminBootMatch[1]);
  assert.equal(parsedAdminBoot.appIconUrl, updatedPayload.appIconUrl);
  assert.equal(parsedAdminBoot.appIconVersion, ver);

  // 5. Switch to SVG preset & verify /favicon.svg serves custom SVG
  const svgPreset = createAppIconSvg('🦅', '#0f172a', '#020617', '#f59e0b');
  const svgUpdatePromise = waitForEvent<{ appIconUrl?: string; appIconVersion?: string }>(
    socket,
    'falconAssetsUpdated',
    (payload) => payload.appIconUrl === svgPreset
  );
  socket.emit('updateFalconAssets', { appIconUrl: svgPreset });
  const svgPayload = await svgUpdatePromise;
  const favSvgRes = await fetch(`${baseUrl}/favicon.svg?v=${svgPayload.appIconVersion}`);
  assert.equal(favSvgRes.status, 200);
  assert.ok((favSvgRes.headers.get('content-type') || '').includes('image/svg+xml'));
  const favSvgBody = await favSvgRes.text();
  assert.ok(favSvgBody.includes('🦅'));

  // 6. Reset back to default
  const resetPromise = waitForEvent<{ appIconUrl?: string }>(
    socket,
    'falconAssetsUpdated',
    (payload) => payload.appIconUrl === DEFAULT_APP_ICON
  );
  socket.emit('updateFalconAssets', { appIconUrl: DEFAULT_APP_ICON });
  await resetPromise;

  const revertedManifest = (await (await fetch(`${baseUrl}/manifest.webmanifest`)).json()) as {
    icons: Array<{ src: string }>;
  };
  assert.ok(revertedManifest.icons.some((i) => i.src === '/pwa-192x192.png'));

  socket.disconnect();
  await stopTempServer();
});
