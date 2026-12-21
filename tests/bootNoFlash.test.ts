import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import net from 'node:net';
import vm from 'node:vm';
import { spawn, type ChildProcess } from 'node:child_process';
import { readDeltaCache } from '../src/utils/clientDeltaCache.ts';
import {
  ensureInitialBootAppearance,
  getResolvedBootAppearance,
  hasResolvedInitialAppearance,
  readWindowBootAppearance
} from '../src/utils/initialBoot.ts';
import { DEFAULT_CHAT_FONT_CSS, resolveFontCssFamily } from '../src/utils/fontLoader.ts';
import { clearSessionUserPrefs, loadUserPrefs, saveUserPrefs } from '../src/utils/userPrefsStorage.ts';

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
      // Waiting for boot
    }
    await new Promise((r) => setTimeout(r, 150));
  }
  throw new Error(`Timed out waiting for ${baseUrl}/health`);
}

let tempDataDir = '';
let serverProcess: ChildProcess | null = null;
let serverUrl = '';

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
  if (tempDataDir) {
    try {
      fs.rmSync(tempDataDir, { recursive: true, force: true });
    } catch {
      // Ignore cleanup race
    }
    tempDataDir = '';
  }
}

after(async () => {
  await stopTempServer();
});

test('Live server injects current theme, customThemes, wallpaper, decorative font & media directly into initial HTML (CSP-safe JSON boot)', async () => {
  const port = await getFreePort();
  tempDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'chathassan-boot-no-flash-'));

  const customThemeId = 'custom-royal-boot-check';
  const liveBanner = 'https://cdn.example.com/live-custom-banner.webp';
  const liveLogo = 'https://cdn.example.com/live-custom-logo.webp';
  const liveMarquee = 'إعلان مباشر جديد </script> للترحيب بالزوار';

  fs.writeFileSync(
    path.join(tempDataDir, 'global_appearance.json'),
    JSON.stringify({
      theme: customThemeId,
      fontFamily: 'Tajawal',
      fontWeight: 'bold',
      wallpaper: 'dark-sapphire',
      bubbleStyle: 'glass',
      bannerUrl: liveBanner,
      logoUrl: liveLogo,
      memberBannerScale: 120,
      memberAvatarScale: 110,
      customThemes: [
        {
          id: customThemeId,
          name: 'ملكي خاص',
          category: 'dark',
          colors: {
            appBg: '#12081e',
            appText: '#f8fafc',
            chatBg: '#180d29',
            headerBg: '#22123b',
            headerText: '#ffffff',
            headerBorder: '#4c1d95',
            subHeaderBg: '#1b0f30',
            subHeaderText: '#e9d5ff',
            bottomBarBg: '#1f1035',
            bottomBarText: '#f3e8ff',
            inputBarBg: '#291747',
            fieldBg: '#2f1b52',
            fieldText: '#ffffff',
            fieldBorder: '#7c3aed',
            bubbleBg: '#2a1848',
            bubbleBorder: '#6d28d9',
            accentText: '#c4b5fd',
            primaryBtnBg: '#8b5cf6',
            primaryBtnText: '#ffffff',
            drawerBg: '#190d2e',
            cardBg: '#251442',
            cardBorder: '#5b21b6'
          }
        }
      ]
    })
  );

  fs.writeFileSync(
    path.join(tempDataDir, 'server_security.json'),
    JSON.stringify({
      emergencyLockdown: false,
      guestsAllowed: true,
      blockExternalLinks: true,
      floodControlRate: 3,
      marqueeTicker: liveMarquee
    })
  );

  const tsxBin = path.join(process.cwd(), 'node_modules', '.bin', 'tsx');
  serverProcess = spawn(tsxBin, ['server.ts'], {
    cwd: process.cwd(),
    env: {
      ...process.env,
      PORT: String(port),
      DATA_DIR: tempDataDir,
      NODE_ENV: 'development',
      DISABLE_HMR: 'true'
    },
    stdio: ['ignore', 'pipe', 'pipe']
  });

  serverUrl = `http://127.0.0.1:${port}`;
  await waitForServerReady(serverUrl, serverProcess);

  const htmlRes = await fetch(`${serverUrl}/`);
  assert.equal(htmlRes.status, 200);
  const cacheControlHtml = htmlRes.headers.get('cache-control') || '';
  assert.ok(cacheControlHtml.includes('no-store'), `Expected no-store Cache-Control on /, got: ${cacheControlHtml}`);

  const html = await htmlRes.text();
  assert.ok(
    html.includes('href="/fonts/tajawal.css"'),
    'Expected active decorative font stylesheet (Tajawal) to be pre-linked in <head>'
  );

  const bootScriptMatch = html.match(/<script id="__chathassan_boot__" type="application\/json">([\s\S]*?)<\/script>/);
  assert.ok(bootScriptMatch, 'Expected CSP-safe <script id="__chathassan_boot__" type="application/json"> in HTML');

  const bootIdx = html.indexOf('id="__chathassan_boot__"');
  const viewportScriptIdx = html.indexOf('<script src="/boot-viewport.js"');
  assert.ok(bootIdx !== -1 && viewportScriptIdx !== -1 && bootIdx < viewportScriptIdx, 'Boot JSON tag must precede /boot-viewport.js');

  const parsedBoot = JSON.parse(bootScriptMatch[1]);
  assert.equal(parsedBoot.success, true);
  assert.equal(parsedBoot.theme, customThemeId);
  assert.equal(parsedBoot.fontFamily, 'Tajawal');
  assert.equal(parsedBoot.fontWeight, 'bold');
  assert.equal(parsedBoot.wallpaper, 'dark-sapphire');
  assert.equal(parsedBoot.bubbleStyle, 'glass');
  assert.equal(parsedBoot.bannerUrl, liveBanner);
  assert.equal(parsedBoot.logoUrl, liveLogo);
  assert.equal(parsedBoot.marqueeTicker, liveMarquee);
  assert.equal(parsedBoot.bootBgHex, '#12081e');
  assert.equal(parsedBoot.isDarkBoot, true);
  assert.equal(parsedBoot.customCssVars?.['--ct-app-bg'], '#12081e');
  assert.equal(parsedBoot.customCssVars?.['--ct-btn-bg'], '#8b5cf6');
  assert.ok(Array.isArray(parsedBoot.customThemes) && parsedBoot.customThemes.length === 1);
  assert.ok(!bootScriptMatch[1].includes('</script>'), 'Unsafe </script> sequence must be escaped in JSON payload');

  const apiRes = await fetch(`${serverUrl}/api/initial-appearance`);
  assert.equal(apiRes.status, 200);
  const apiCacheControl = apiRes.headers.get('cache-control') || '';
  assert.ok(apiCacheControl.includes('no-store'), `Expected no-store on /api/initial-appearance, got: ${apiCacheControl}`);
  const apiJson = await apiRes.json();
  assert.equal(apiJson.theme, customThemeId);
  assert.equal(apiJson.fontFamily, 'Tajawal');
  assert.equal(apiJson.wallpaper, 'dark-sapphire');
  assert.equal(apiJson.bannerUrl, liveBanner);
  assert.equal(apiJson.marqueeTicker, liveMarquee);
  assert.ok(Array.isArray(apiJson.customThemes) && apiJson.customThemes.length === 1);
  assert.ok(apiJson.dehydratedEmblems && typeof apiJson.dehydratedEmblems === 'object');

  const adminHtmlRes = await fetch(`${serverUrl}/admin`);
  assert.equal(adminHtmlRes.status, 200);
  const adminCacheControl = adminHtmlRes.headers.get('cache-control') || '';
  assert.ok(adminCacheControl.includes('no-store'), `Expected no-store Cache-Control on /admin, got: ${adminCacheControl}`);
  const adminHtml = await adminHtmlRes.text();
  assert.ok(adminHtml.includes('data-portal="admin"'), 'Expected data-portal="admin" on /admin HTML');
  const adminBootMatch = adminHtml.match(/<script id="__chathassan_boot__" type="application\/json">([\s\S]*?)<\/script>/);
  assert.ok(adminBootMatch, 'Expected CSP-safe boot JSON inside /admin HTML');
  const adminBootIdx = adminHtml.indexOf('id="__chathassan_boot__"');
  const adminViewportIdx = adminHtml.indexOf('<script src="/boot-viewport.js"');
  assert.ok(adminBootIdx !== -1 && adminViewportIdx !== -1 && adminBootIdx < adminViewportIdx);
  const parsedAdminBoot = JSON.parse(adminBootMatch[1]);
  assert.equal(parsedAdminBoot.success, true);
  assert.equal(parsedAdminBoot.bannerUrl, liveBanner);
  assert.equal(parsedAdminBoot.logoUrl, liveLogo);
  assert.equal(parsedAdminBoot.fontWeight, 'bold');
  assert.ok(Array.isArray(parsedAdminBoot.customThemes) && parsedAdminBoot.customThemes.length === 1);

  await stopTempServer();
});

test('boot-viewport.js and initialBoot hydrate #__chathassan_boot__ synchronously before first React paint without network fetch', async () => {
  const bootViewportCode = fs.readFileSync(path.join(process.cwd(), 'public/boot-viewport.js'), 'utf8');
  const bootPayload = {
    success: true,
    appearanceVersion: 'boot_v42',
    emblemsVersion: 'emb_v9',
    theme: 'custom-test-mint',
    fontFamily: 'Amiri',
    fontWeight: 'bold',
    wallpaper: 'light-mint',
    bubbleStyle: 'minimal',
    bannerUrl: 'https://cdn.example.com/banner-v42.webp',
    logoUrl: 'https://cdn.example.com/logo-v42.webp',
    marqueeTicker: 'شريط تجريبي محدث',
    bootBgHex: '#ecfdf5',
    isDarkBoot: false,
    customCssVars: {
      '--ct-app-bg': '#ecfdf5',
      '--ct-btn-bg': '#10b981'
    },
    customThemes: [],
    dehydratedEmblems: {
      ver: 1,
      defaultFalconChatBanner: false,
      falconChatBanner: 'https://cdn.example.com/banner-v42.webp',
      defaultFalconAvatarIcon: false,
      falconAvatarIcon: 'https://cdn.example.com/logo-v42.webp'
    }
  };

  const styleMap = new Map<string, string>();
  const attrMap = new Map<string, string>();
  const classes = new Set<string>(['dark']);
  const appendedLinks: Array<Record<string, unknown>> = [];
  let fetchCalls = 0;

  const rootEl = {
    style: {
      setProperty: (k: string, v: string) => styleMap.set(k, String(v)),
      removeProperty: (k: string) => styleMap.delete(k)
    },
    classList: {
      add: (c: string) => classes.add(c),
      remove: (c: string) => classes.delete(c),
      contains: (c: string) => classes.has(c)
    },
    setAttribute: (k: string, v: string) => attrMap.set(k, String(v)),
    getAttribute: (k: string) => attrMap.get(k) || null
  };

  const fakeWin: Record<string, unknown> = {
    innerHeight: 844,
    visualViewport: { height: 844 },
    addEventListener: () => {},
    removeEventListener: () => {}
  };
  const fakeDoc = {
    documentElement: rootEl,
    head: {
      appendChild: (node: Record<string, unknown>) => {
        appendedLinks.push(node);
        return node;
      }
    },
    getElementById: (id: string) =>
      id === '__chathassan_boot__' ? { textContent: JSON.stringify(bootPayload) } : null,
    querySelector: () => null,
    createElement: () => ({ rel: '', href: '', setAttribute() {} }),
    addEventListener: () => {},
    removeEventListener: () => {}
  };

  vm.runInNewContext(bootViewportCode, { window: fakeWin, document: fakeDoc });

  assert.equal(styleMap.get('--app-height'), '844px');
  assert.equal(styleMap.get('--theme-app-bg'), '#ecfdf5');
  assert.equal(styleMap.get('--chat-font-family'), "'Amiri', Georgia, serif");
  assert.equal(styleMap.get('--ct-app-bg'), '#ecfdf5');
  assert.equal(styleMap.get('--ct-btn-bg'), '#10b981');
  assert.equal(classes.has('dark'), false, 'Light theme boot must remove .dark synchronously');
  assert.equal(attrMap.get('data-chat-font-weight'), 'bold');

  const g = globalThis as unknown as {
    window?: unknown;
    document?: unknown;
    fetch?: unknown;
    localStorage?: unknown;
  };
  const origWin = g.window;
  const origDoc = g.document;
  const origFetch = g.fetch;
  const origLs = g.localStorage;
  const lsStore = new Map<string, string>();
  g.localStorage = {
    getItem: (k: string) => (lsStore.has(k) ? lsStore.get(k)! : null),
    setItem: (k: string, v: string) => lsStore.set(k, String(v)),
    removeItem: (k: string) => lsStore.delete(k),
    clear: () => lsStore.clear(),
    key: (i: number) => Array.from(lsStore.keys())[i] ?? null,
    get length() {
      return lsStore.size;
    }
  };
  g.window = fakeWin;
  g.document = fakeDoc;
  g.fetch = async () => {
    fetchCalls += 1;
    throw new Error('fetch should not be called when HTML boot tag is present');
  };

  try {
    delete fakeWin.__CHATHASSAN_BOOT__;
    const fromTag = readWindowBootAppearance();
    assert.ok(fromTag && fromTag.emblemsConfig, 'readWindowBootAppearance must parse #__chathassan_boot__ and rehydrate emblems');
    assert.equal(fromTag.emblemsConfig.falconChatBanner, 'https://cdn.example.com/banner-v42.webp');

    const resolved = await ensureInitialBootAppearance(500);
    assert.equal(fetchCalls, 0, 'Must resolve synchronously from HTML boot without network fetch');
    assert.ok(resolved && hasResolvedInitialAppearance());
    assert.equal(getResolvedBootAppearance()?.theme, 'custom-test-mint');
    assert.equal(getResolvedBootAppearance()?.marqueeTicker, 'شريط تجريبي محدث');

    const cached = readDeltaCache();
    assert.equal(cached.versions.appearance, 'boot_v42');
    assert.equal(cached.data.globalAppearance?.wallpaper, 'light-mint');
    assert.equal(cached.data.globalAppearance?.fontFamily, 'Amiri');
    assert.equal(cached.data.serverSecurity?.marqueeTicker, 'شريط تجريبي محدث');
    assert.ok(
      appendedLinks.some((node) => node.href === '/fonts/amiri.css'),
      'Decorative font CSS must be queued before first render'
    );
  } finally {
    g.window = origWin;
    g.document = origDoc;
    g.fetch = origFetch;
    g.localStorage = origLs;
  }
});

test('boot-viewport.js isolates admin portal styling, resolveFontCssFamily resolves fonts, and logout resets personal appearance overrides', () => {
  const bootViewportCode = fs.readFileSync(path.join(process.cwd(), 'public/boot-viewport.js'), 'utf8');
  const styleMap = new Map<string, string>();
  const attrMap = new Map<string, string>([['data-portal', 'admin']]);
  const classes = new Set<string>();

  const rootEl = {
    style: {
      setProperty: (k: string, v: string) => styleMap.set(k, String(v)),
      removeProperty: (k: string) => styleMap.delete(k)
    },
    classList: {
      add: (c: string) => classes.add(c),
      remove: (c: string) => classes.delete(c),
      contains: (c: string) => classes.has(c)
    },
    setAttribute: (k: string, v: string) => attrMap.set(k, String(v)),
    getAttribute: (k: string) => attrMap.get(k) || null,
    removeAttribute: (k: string) => attrMap.delete(k)
  };

  const fakeWin: Record<string, unknown> = {
    innerHeight: 900,
    location: { pathname: '/admin' },
    addEventListener: () => {},
    removeEventListener: () => {}
  };
  const fakeDoc = {
    documentElement: rootEl,
    getElementById: (id: string) =>
      id === '__chathassan_boot__'
        ? {
            textContent: JSON.stringify({
              success: true,
              bootBgHex: '#12081e',
              isDarkBoot: true,
              fontFamily: 'Aref Ruqaa',
              fontWeight: 'bold'
            })
          }
        : null
  };

  vm.runInNewContext(bootViewportCode, { window: fakeWin, document: fakeDoc });

  assert.ok(fakeWin.__CHATHASSAN_BOOT__, 'Admin portal must still expose window.__CHATHASSAN_BOOT__');
  assert.equal(classes.has('dark'), false, 'Admin portal must never receive .dark class from chat theme');
  assert.equal(styleMap.has('--theme-app-bg'), false, 'Admin portal must not inherit chat background CSS var');
  assert.equal(styleMap.has('--chat-font-family'), false, 'Admin portal must not inherit decorative chat font CSS var');

  assert.equal(resolveFontCssFamily('Amiri'), "'Amiri', Georgia, serif");
  assert.equal(resolveFontCssFamily('Tajawal'), "'Tajawal', 'Cairo', system-ui, sans-serif");
  assert.equal(resolveFontCssFamily('unknown-font'), DEFAULT_CHAT_FONT_CSS);

  const store = new Map<string, string>();
  const mockStorage = {
    getItem: (k: string) => (store.has(k) ? store.get(k)! : null),
    setItem: (k: string, v: string) => store.set(k, String(v)),
    removeItem: (k: string) => store.delete(k)
  };
  const g = globalThis as unknown as { window?: unknown; localStorage?: unknown };
  const origWin = g.window;
  const origLs = g.localStorage;
  g.window = { localStorage: mockStorage };
  g.localStorage = mockStorage;
  try {
    saveUserPrefs({
      username: 'member1',
      theme: 'custom-dark-theme',
      fontFamily: 'Amiri',
      chatFontWeight: 'black',
      wallpaper: 'sunset-gold',
      bubbleStyle: 'glass',
      nameColor: '#ff00aa',
      nightMode: true,
      eyeComfort: true
    });
    clearSessionUserPrefs();
    const afterLogout = loadUserPrefs();
    assert.equal(afterLogout.username, undefined);
    assert.equal(afterLogout.theme, undefined);
    assert.equal(afterLogout.fontFamily, undefined);
    assert.equal(afterLogout.chatFontWeight, undefined);
    assert.equal(afterLogout.wallpaper, undefined);
    assert.equal(afterLogout.bubbleStyle, undefined);
    assert.equal(afterLogout.nameColor, undefined);
    assert.equal(afterLogout.nightMode, true, 'Device comfort prefs should persist across logout');
    assert.equal(afterLogout.eyeComfort, true);
  } finally {
    g.window = origWin;
    g.localStorage = origLs;
  }

  const regSocketSrc = fs.readFileSync(
    path.join(process.cwd(), 'src/services/socket/registerConfigSyncSocketEvents.ts'),
    'utf8'
  );
  const globalUpdateBlock = regSocketSrc.match(/reg\.on\(\s*'globalAppearanceUpdated'[\s\S]*?\n\s*\}\);\n\s*\}\);|reg\.on\(\s*'globalAppearanceUpdated'[\s\S]*?\n\s*\);/);
  assert.ok(globalUpdateBlock, 'Expected globalAppearanceUpdated listener');
  assert.doesNotMatch(globalUpdateBlock[0], /saveUserPrefs\(/, 'globalAppearanceUpdated must not pollute localStorage userPrefs');
  assert.match(globalUpdateBlock[0], /ensureFontLoaded\(/, 'globalAppearanceUpdated must load broadcast decorative fonts');
});
