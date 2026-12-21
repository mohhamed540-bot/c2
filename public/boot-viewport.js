/* global window, document */
(function () {
  try {
    var r = document.documentElement;
    var h = window.visualViewport ? Math.round(window.visualViewport.height) : window.innerHeight;
    r.style.setProperty('--app-height', h + 'px');

    var bootEl = document.getElementById('__chathassan_boot__');
    var b = window.__CHATHASSAN_BOOT__;
    if (!b && bootEl && bootEl.textContent) {
      b = JSON.parse(bootEl.textContent);
      window.__CHATHASSAN_BOOT__ = b;
    }
    if (!b || typeof b !== 'object') return;

    var pathname = (window.location && window.location.pathname) || '';
    var isAdminPortal =
      (typeof r.getAttribute === 'function' && r.getAttribute('data-portal') === 'admin') ||
      /^\/admin(\/|$)/i.test(pathname);
    if (isAdminPortal) return;

    if (b.bootBgHex) {
      r.style.setProperty('--theme-app-bg', b.bootBgHex);
    }
    if (b.isDarkBoot) {
      r.classList.add('dark');
    } else {
      r.classList.remove('dark');
    }
    var fontStacks = {
      Cairo: "'Cairo', 'Inter', system-ui, sans-serif",
      Tajawal: "'Tajawal', 'Cairo', system-ui, sans-serif",
      Almarai: "'Almarai', 'Cairo', system-ui, sans-serif",
      Amiri: "'Amiri', Georgia, serif",
      'Aref Ruqaa': "'Aref Ruqaa', Georgia, serif",
      'Noto Naskh Arabic': "'Noto Naskh Arabic', Georgia, serif",
      system: "system-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI', Tahoma, Arial, sans-serif"
    };
    if (b.fontFamily && fontStacks[b.fontFamily]) {
      r.style.setProperty('--chat-font-family', fontStacks[b.fontFamily]);
    }
    if (b.fontWeight && b.fontWeight !== 'default') {
      r.setAttribute('data-chat-font-weight', b.fontWeight);
    } else if (typeof r.removeAttribute === 'function') {
      r.removeAttribute('data-chat-font-weight');
    }
    if (b.customCssVars && typeof b.customCssVars === 'object') {
      var ks = Object.keys(b.customCssVars);
      for (var i = 0; i < ks.length; i++) {
        var val = b.customCssVars[ks[i]];
        if (val) r.style.setProperty(ks[i], val);
      }
    }
  } catch {
    // Ignore viewport/boot hydration errors on restricted environments
  }
})();
