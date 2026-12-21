import express, { type Express } from 'express';
import fs from 'fs';
import path from 'path';
import type { Server as HttpServer } from 'http';
import { serverLogger as logger } from '../utils/logger.ts';
import { sharedClusterStore } from '../cluster/sharedClusterStore.ts';
import { extractSessionAuthFromRequest } from './authCookieHelpers.ts';
import {
  buildDynamicManifestJson,
  renderAppIconVariant,
  type AppIconVariant
} from '../media/appIconBuilder.ts';
import { DEFAULT_APP_ICON } from '../../src/utils/emblemsSystem.ts';
import { computeAppIconCacheVersion, isCustomAppIconUrl } from '../../src/utils/appIconSync.ts';
import { THEME_STYLES } from '../../src/constants/themeStylesMap.ts';
import { shouldReturn404ForMissingStaticAsset } from '../utils/retentionAndMediaPolicy.ts';
import type { UserSession } from '../types.ts';
import {
  ROOT_DIR,
  uploadsDir,
  users,
  adminPanelUsers,
  pendingClosingTimers,
  chatHistory,
  serverState,
  getServerIo
} from '../state/serverState.ts';
import {
  buildInitialAppearancePayload,
  injectBootAppearanceIntoHtml
} from '../config/configStore.ts';
import { resolveVerifiedHttpSessionClusterAware } from '../security/sessionAndIdentityService.ts';
import {
  clearPendingPresenceTimersForUser,
  emitPresenceDelta,
  emitRoomPresenceDelta,
  finalizeDisconnectedUserOffline,
  scheduleOfflineGraceTimer
} from '../realtime/presenceAndBroadcastService.ts';
import { getFlagFromCountryCode } from '../utils/passwordAndMediaUtils.ts';

export interface PresenceHttpRoutesDeps {
  isValidSameOriginMutation: (req: express.Request) => boolean;
}

export function registerPresenceAndHttpRoutes(app: Express, deps: PresenceHttpRoutesDeps): void {
  const { isValidSameOriginMutation } = deps;

  // Ultra-Fast Initial Appearance Endpoint: Delivers live approved banner, logo, wallpaper, font, and customThemes instantly
  app.get('/api/initial-appearance', (_req, res) => {
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
    res.setHeader('Pragma', 'no-cache');
    res.setHeader('Expires', '0');
    res.json(buildInitialAppearancePayload());
  });

  app.get('/api/theme-style/:themeId', (req, res) => {
    const rawId = typeof req.params.themeId === 'string' ? req.params.themeId.trim() : '';
    if (!rawId || !/^[a-zA-Z0-9_-]{1,64}$/.test(rawId)) {
      res.status(400).json({ success: false, error: 'Invalid themeId' });
      return;
    }
    const style = THEME_STYLES[rawId];
    if (!style) {
      res.status(404).json({ success: false, error: 'Theme not found' });
      return;
    }
    res.setHeader('Cache-Control', 'public, max-age=86400');
    res.json({ success: true, id: rawId, style });
  });

  // Self-contained Geo Flag API (inspects verified cloud headers only)
  app.get('/api/geo-flag', (req, res) => {
    const trustCf = process.env.TRUST_CF_HEADER === 'true';
    const hasVerifiedCloud = Boolean(
      (trustCf && req.headers['cf-ray']) || req.headers['x-appengine-country'] || trustCf
    );
    const rawCountry = hasVerifiedCloud
      ? ((req.headers['cf-ipcountry'] || req.headers['x-appengine-country'] || req.headers['x-country-code']) as string) || ''
      : '';
    const cfCountry = rawCountry && rawCountry !== 'XX' && rawCountry !== 'T1' ? rawCountry : '';
    const flag = cfCountry ? getFlagFromCountryCode(cfCountry) : null;
    res.json({
      countryCode: cfCountry || null,
      flag: flag || null
    });
  });

  app.post('/api/presence-heartbeat', express.text({ type: 'text/plain', limit: '64kb' }), async (req, res) => {
    const io = getServerIo();
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
    if (!isValidSameOriginMutation(req)) {
      return res.status(403).json({ ok: false, error: 'Forbidden origin' });
    }
    let payload: {
      sessionToken?: unknown;
      username?: unknown;
      keepOnline?: unknown;
      presenceState?: unknown;
      appVisible?: unknown;
    } = {};
    if (typeof req.body === 'string') {
      try {
        const parsed: unknown = JSON.parse(req.body);
        if (parsed && typeof parsed === 'object') {
          payload = parsed as typeof payload;
        }
      } catch {
        payload = {};
      }
    } else if (req.body && typeof req.body === 'object') {
      payload = req.body as typeof payload;
    }
    const cookieAuth = extractSessionAuthFromRequest(req);
    const bodyToken = typeof payload?.sessionToken === 'string' ? payload.sessionToken.trim() : '';
    const sessionToken = cookieAuth.token || bodyToken;
    const username = typeof payload?.username === 'string' ? payload.username.trim() : '';
    const keepOnline = payload?.keepOnline !== false;
    const requestedState: 'online' | 'away' | null =
      payload?.presenceState === 'away' ? 'away' : payload?.presenceState === 'online' ? 'online' : null;
    const appVisible = typeof payload?.appVisible === 'boolean' ? payload.appVisible : requestedState === 'online';

    if (!sessionToken) {
      return res.status(200).json({ ok: false, loggedOut: true });
    }

    let session: UserSession | null;
    try {
      session = await resolveVerifiedHttpSessionClusterAware(
        sessionToken,
        username || undefined,
        cookieAuth.cookieUserId || undefined
      );
    } catch {
      return res.status(503).json({ ok: false, transient: true });
    }
    if (!session) {
      return res.status(200).json({ ok: false, loggedOut: true });
    }

    const now = Date.now();
    const uLower = session.user.username.toLowerCase();
    session.lastActiveTime = now;

    if (pendingClosingTimers.has(uLower)) {
      clearTimeout(pendingClosingTimers.get(uLower)!);
      pendingClosingTimers.delete(uLower);
    }

    const activeUser = users.find((u) => u.username.toLowerCase() === uLower);
    const activeSocketAlive = Boolean(io.sockets.sockets.get(session.currentSocketId)?.connected);
    let presenceChanged = false;

    if (activeUser) {
      activeUser.lastActiveTime = now;
      if (activeSocketAlive) {
        activeUser.isSuspendedReconnect = false;
        session.user.isSuspendedReconnect = false;
        const targetState: 'online' | 'away' =
          requestedState === 'away' || (!appVisible && activeUser.presenceState === 'away')
            ? 'away'
            : 'online';
        if (activeUser.presenceState !== targetState && (keepOnline || targetState === 'away')) {
          activeUser.presenceState = targetState;
          session.user.presenceState = targetState;
          presenceChanged = true;
        }
      } else {
        // Critical: if socket is disconnected, ALWAYS keep the offlineGraceSeconds timer armed from this heartbeat
        // so dropping off network afterward still expires offline within offlineGraceSeconds instead of sticking!
        scheduleOfflineGraceTimer(session.user.username, activeUser.id);
      }
    } else {
      // Do NOT push a dead-socket user back into live room presence via HTTP heartbeat;
      // return activeSocketAlive=false so any living background client wakes and runs restoreSession.
      session.user.presenceState = 'offline';
    }

    if (presenceChanged && activeUser) {
      io.emit('userPresenceUpdated', {
        userId: activeUser.id,
        username: activeUser.username,
        state: activeUser.presenceState || 'online'
      });
      emitRoomPresenceDelta(activeUser.room, 'update', activeUser);
      emitPresenceDelta('update', activeUser);
    }

    return res.status(200).json({
      ok: true,
      presenceState: activeUser?.presenceState || 'offline',
      activeSocketAlive,
      serverTime: now
    });
  });

  app.post('/api/presence-closing', express.text({ type: 'text/plain', limit: '64kb' }), async (req, res) => {
    const io = getServerIo();
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
    if (!isValidSameOriginMutation(req)) {
      return res.status(403).json({ ok: false, error: 'Forbidden origin' });
    }
    let payload: { sessionToken?: unknown; username?: unknown } = {};
    if (typeof req.body === 'string') {
      try {
        const parsed: unknown = JSON.parse(req.body);
        if (parsed && typeof parsed === 'object') {
          payload = parsed as typeof payload;
        }
      } catch {
        payload = {};
      }
    } else if (req.body && typeof req.body === 'object') {
      payload = req.body as typeof payload;
    }

    const cookieAuth = extractSessionAuthFromRequest(req);
    const bodyToken = typeof payload?.sessionToken === 'string' ? payload.sessionToken.trim() : '';
    const sessionToken = cookieAuth.token || bodyToken;
    const username = typeof payload?.username === 'string' ? payload.username.trim() : '';

    if (!sessionToken) {
      return res.status(200).json({ ok: true, alreadyGone: true });
    }

    let session: UserSession | null;
    try {
      session = await resolveVerifiedHttpSessionClusterAware(
        sessionToken,
        username || undefined,
        cookieAuth.cookieUserId || undefined
      );
    } catch {
      return res.status(503).json({ ok: false, transient: true });
    }
    if (!session) {
      return res.status(200).json({ ok: true, alreadyGone: true });
    }

    const uLower = session.user.username.toLowerCase();
    const closingSocketId = session.currentSocketId;
    const activeUser = users.find((u) => u.username.toLowerCase() === uLower);
    if (!activeUser) {
      clearPendingPresenceTimersForUser(uLower);
      session.user.presenceState = 'offline';
      return res.status(200).json({ ok: true, offlineNow: true });
    }

    const hasActiveAdminPanelClient = Array.from(adminPanelUsers.entries()).some(
      ([aid, au]) =>
        au.username.toLowerCase() === uLower && Boolean(io.sockets.sockets.get(aid)?.connected)
    );
    if (hasActiveAdminPanelClient) {
      return res.status(200).json({ ok: true, adminPanelActive: true });
    }

    const sockAlive = Boolean(io.sockets.sockets.get(activeUser.id)?.connected);
    if (!sockAlive) {
      finalizeDisconnectedUserOffline(activeUser, activeUser.id, 'browser_close');
      return res.status(200).json({ ok: true, offlineNow: true });
    }

    // If the TCP FIN hasn't settled yet when SW sends closing after confirming 0 window clients,
    // allow a brief 2.5s window (cancelled immediately if restoreSession/joinRoom/keepAlivePing arrives).
    if (pendingClosingTimers.has(uLower)) {
      clearTimeout(pendingClosingTimers.get(uLower)!);
    }
    const closeTimer = setTimeout(() => {
      pendingClosingTimers.delete(uLower);
      const currentU = users.find((u) => u.username.toLowerCase() === uLower);
      if (currentU && currentU.id === closingSocketId) {
        finalizeDisconnectedUserOffline(currentU, closingSocketId, 'browser_close', true);
      }
    }, 2500);
    if (typeof closeTimer.unref === 'function') closeTimer.unref();
    pendingClosingTimers.set(uLower, closeTimer);

    return res.status(200).json({ ok: true, scheduledClose: true });
  });

  // REST API & Health Check Endpoints
  app.get(['/health', '/api/health'], (_req, res) => {
    res.status(200).json({
      status: 'healthy',
      uptime: Math.floor(process.uptime()),
      timestamp: Date.now(),
      onlineUsers: users.filter((u) => u.presenceState !== 'offline' || u.isBot).length,
      activeRooms: serverState.chatRooms.length,
      version: '1.0.0',
      ...sharedClusterStore.getStatus()
    });
  });

  app.get('/api/stats', (_req, res) => {
    res.json({
      onlineUsers: users.filter((u) => u.presenceState !== 'offline' || u.isBot).length,
      activeRooms: serverState.chatRooms.length,
      totalMessages: chatHistory.length
    });
  });
}

export async function registerStaticAndClientDeliveryRoutes(
  app: Express,
  httpServer: HttpServer
): Promise<void> {
  const isProd = process.env.NODE_ENV === 'production';
  const isHmrDisabled = process.env.DISABLE_HMR === 'true';

  const getActiveAppIconUrl = () =>
    serverState.globalAppearance.appIconUrl || serverState.emblemsConfig.appIconUrl || DEFAULT_APP_ICON;

  let cachedBaseManifestRaw: Record<string, unknown> | null = null;
  const loadBaseManifestJson = (): Record<string, unknown> => {
    if (cachedBaseManifestRaw) return cachedBaseManifestRaw;
    const candidates = [
      path.join(ROOT_DIR, 'public', 'manifest.webmanifest'),
      path.join(ROOT_DIR, 'dist', 'manifest.webmanifest')
    ];
    for (const candidate of candidates) {
      if (fs.existsSync(candidate)) {
        try {
          cachedBaseManifestRaw = JSON.parse(fs.readFileSync(candidate, 'utf8')) as Record<string, unknown>;
          return cachedBaseManifestRaw;
        } catch {}
      }
    }
    return {
      name: 'شات حسان برو',
      short_name: 'حسان برو',
      start_url: '/',
      display: 'standalone',
      icons: []
    };
  };

  app.get('/manifest.webmanifest', (_req, res) => {
    const activeIcon = getActiveAppIconUrl();
    const manifestJson = buildDynamicManifestJson(
      loadBaseManifestJson(),
      activeIcon,
      computeAppIconCacheVersion(activeIcon)
    );
    res
      .status(200)
      .setHeader('Content-Type', 'application/manifest+json; charset=utf-8')
      .setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate')
      .send(JSON.stringify(manifestJson, null, 2));
  });

  app.get('/admin.webmanifest', (_req, res) => {
    const candidates = [
      path.join(ROOT_DIR, 'public', 'admin.webmanifest'),
      path.join(ROOT_DIR, 'dist', 'admin.webmanifest')
    ];
    for (const candidate of candidates) {
      if (fs.existsSync(candidate)) {
        return res
          .status(200)
          .setHeader('Content-Type', 'application/manifest+json; charset=utf-8')
          .setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate')
          .send(fs.readFileSync(candidate, 'utf8'));
      }
    }
    return res
      .status(200)
      .setHeader('Content-Type', 'application/manifest+json; charset=utf-8')
      .send(
        JSON.stringify({
          id: '/admin.html',
          name: 'لوحة تحكم شات حسان برو',
          short_name: 'إدارة حسان برو',
          start_url: '/admin.html',
          scope: '/admin.html',
          display: 'standalone',
          background_color: '#ffffff',
          theme_color: '#ffffff',
          icons: []
        })
      );
  });

  const dynamicIconRouteVariants: Array<{ path: string; variant: AppIconVariant }> = [
    { path: '/pwa-192x192.png', variant: '192' },
    { path: '/pwa-512x512.png', variant: '512' },
    { path: '/pwa-maskable-512x512.png', variant: 'maskable' },
    { path: '/apple-touch-icon.png', variant: 'apple' },
    { path: '/favicon.svg', variant: 'favicon' }
  ];
  for (const { path: routePath, variant } of dynamicIconRouteVariants) {
    app.get(routePath, async (_req, res, next) => {
      const activeIcon = getActiveAppIconUrl();
      if (!isCustomAppIconUrl(activeIcon)) {
        const rel = routePath.replace(/^\/+/, '');
        const hasStatic =
          fs.existsSync(path.join(ROOT_DIR, 'public', rel)) ||
          fs.existsSync(path.join(ROOT_DIR, 'dist', rel));
        if (!hasStatic) {
          return res.status(204).end();
        }
        return next();
      }
      const rendered = await renderAppIconVariant(activeIcon, variant, uploadsDir);
      if (!rendered) {
        return next();
      }
      const ver = computeAppIconCacheVersion(activeIcon);
      return res
        .status(200)
        .setHeader('Content-Type', rendered.contentType)
        .setHeader('Cache-Control', 'public, max-age=0, must-revalidate')
        .setHeader('ETag', `"app-icon-${variant}-${ver}"`)
        .send(rendered.buffer);
    });
  }

  const rewriteAdminRoute = (req: express.Request, _res: express.Response, next: express.NextFunction) => {
    if (/^\/admin(\/|$|\?)/i.test(req.url)) {
      const qIndex = req.url.indexOf('?');
      req.url = '/admin.html' + (qIndex !== -1 ? req.url.slice(qIndex) : '');
    }
    next();
  };

  if (!isProd || !fs.existsSync(path.join(ROOT_DIR, 'dist'))) {
    if (isProd) {
      logger.warn('⚠️ [Production Warning] dist/ folder not found. Falling back to dynamic Vite dev server so the app runs smoothly!');
    }
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: isHmrDisabled
          ? false
          : {
              server: httpServer
            }
      },
      appType: 'mpa'
    });
    const devViteBootId = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
    const devViteMetadataPath = path.join(ROOT_DIR, 'node_modules', '.vite', 'deps', '_metadata.json');
    const getCurrentDevViteHash = (): string => {
      try {
        if (fs.existsSync(devViteMetadataPath)) {
          const parsed = JSON.parse(fs.readFileSync(devViteMetadataPath, 'utf8')) as { browserHash?: string };
          if (typeof parsed?.browserHash === 'string' && parsed.browserHash.trim()) {
            return `${devViteBootId}:${parsed.browserHash.trim()}`;
          }
        }
      } catch {}
      return devViteBootId;
    };
    const injectDevViteMeta = (html: string): string => {
      const hashTag = `<meta name="chathassan-dev-vite-hash" content="${getCurrentDevViteHash()}" />`;
      return html.includes('</head>') ? html.replace('</head>', `${hashTag}</head>`) : html;
    };
    app.get('/api/dev-vite-hash', (_req, res) => {
      res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
      res.setHeader('Pragma', 'no-cache');
      res.setHeader('Expires', '0');
      res.json({ hash: getCurrentDevViteHash() });
    });
    const devIndexHtmlPath = path.join(ROOT_DIR, 'index.html');
    const devAdminHtmlPath = path.join(ROOT_DIR, 'admin.html');
    app.get(['/admin', '/admin/*', '/admin.html'], async (req, res, next) => {
      try {
        if (!fs.existsSync(devAdminHtmlPath)) {
          return next();
        }
        const rawHtml = fs.readFileSync(devAdminHtmlPath, 'utf8');
        const transformed = await vite.transformIndexHtml(req.originalUrl, rawHtml);
        res
          .status(200)
          .setHeader('Content-Type', 'text/html; charset=utf-8')
          .setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate')
          .end(injectDevViteMeta(injectBootAppearanceIntoHtml(transformed)));
      } catch (err) {
        next(err);
      }
    });
    app.use(rewriteAdminRoute);
    app.get(['/', '/index.html'], async (req, res, next) => {
      try {
        const rawHtml = fs.readFileSync(devIndexHtmlPath, 'utf8');
        const transformed = await vite.transformIndexHtml(req.originalUrl, rawHtml);
        res
          .status(200)
          .setHeader('Content-Type', 'text/html; charset=utf-8')
          .setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate')
          .end(injectDevViteMeta(injectBootAppearanceIntoHtml(transformed)));
      } catch (err) {
        next(err);
      }
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(ROOT_DIR, 'dist');
    const prodIndexHtmlPath = path.join(distPath, 'index.html');
    const prodAdminHtmlPath = path.join(distPath, 'admin.html');
    let cachedProdIndexTemplate: string | null = null;
    let cachedProdAdminTemplate: string | null = null;
    const getProdIndexTemplate = (): string => {
      if (!cachedProdIndexTemplate) {
        cachedProdIndexTemplate = fs.readFileSync(prodIndexHtmlPath, 'utf8');
      }
      return cachedProdIndexTemplate;
    };
    const getProdAdminTemplate = (): string | null => {
      if (!cachedProdAdminTemplate && fs.existsSync(prodAdminHtmlPath)) {
        cachedProdAdminTemplate = fs.readFileSync(prodAdminHtmlPath, 'utf8');
      }
      return cachedProdAdminTemplate;
    };
    const sendBootProdIndex = (_req: express.Request, res: express.Response) => {
      res.setHeader('Content-Type', 'text/html; charset=utf-8');
      res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
      res.setHeader('Pragma', 'no-cache');
      res.setHeader('Expires', '0');
      res.send(injectBootAppearanceIntoHtml(getProdIndexTemplate()));
    };
    app.use(
      express.static(distPath, {
        index: false,
        maxAge: '1d',
        etag: true,
        setHeaders: (res, filePath) => {
          const normalized = filePath.replace(/\\/g, '/');
          if (filePath.endsWith('.html') || filePath.endsWith('sw.js') || filePath.endsWith('.webmanifest')) {
            res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
            res.setHeader('Pragma', 'no-cache');
            res.setHeader('Expires', '0');
          } else if (normalized.endsWith('/boot-viewport.js')) {
            res.setHeader('Cache-Control', 'public, max-age=0, must-revalidate');
          } else if (normalized.includes('/assets/')) {
            res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
          } else {
            res.setHeader('Cache-Control', 'public, max-age=86400, stale-while-revalidate=604800');
          }
        }
      })
    );
    app.get(/^\/admin(\/.*)?$/i, (_req, res) => {
      res.setHeader('Content-Type', 'text/html; charset=utf-8');
      res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
      res.setHeader('Pragma', 'no-cache');
      res.setHeader('Expires', '0');
      const adminTemplate = getProdAdminTemplate();
      if (adminTemplate) {
        res.send(injectBootAppearanceIntoHtml(adminTemplate));
      } else {
        sendBootProdIndex(_req, res);
      }
    });
    app.get(['/', '/index.html'], sendBootProdIndex);
    app.get('*', (req, res, next) => {
      if (req.path.startsWith('/api/') || req.path.startsWith('/socket.io/')) {
        return next();
      }
      if (shouldReturn404ForMissingStaticAsset(req.path)) {
        return res.status(404).end();
      }
      sendBootProdIndex(req, res);
    });
  }

  app.use((err: unknown, req: express.Request, res: express.Response, next: express.NextFunction) => {
    if (res.headersSent) {
      return next(err);
    }
    const statusCandidate =
      err && typeof err === 'object' && 'status' in err && typeof (err as { status?: unknown }).status === 'number'
        ? (err as { status: number }).status
        : 500;
    const status = statusCandidate >= 400 && statusCandidate < 600 ? statusCandidate : 500;
    logger.error(`[Express Error] ${req.method} ${req.originalUrl}:`, err);
    if (req.path.startsWith('/api/')) {
      return res.status(status).json({
        ok: false,
        error: status >= 500 ? 'حدث خطأ داخلي في الخادم.' : 'طلب غير صالح.'
      });
    }
    return res.status(status).type('text/plain; charset=utf-8').send('حدث خطأ داخلي في الخادم.');
  });
}
