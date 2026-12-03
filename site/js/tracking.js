// ── tracking.js — Firebase event tracking for Maña Maps ──
// Loaded after app modules so it can safely wrap existing globals.
// Works with the Firebase web SDK when present, and falls back to the public
// Firestore REST endpoint on pages that do not load the SDK (gallery, landing).

(function() {
  if (window.__manaTrackingLoaded) return;
  window.__manaTrackingLoaded = true;

  // ── Config resolution ──
  function resolveConfig() {
    if (window.ManaFirebase && typeof window.ManaFirebase.getConfig === 'function') {
      try {
        var c = window.ManaFirebase.getConfig();
        if (c && c.projectId) return c;
      } catch (e) {}
    }
    var cfgs = window.MANA_FIREBASE_CONFIGS;
    if (cfgs) {
      var host = (typeof location !== 'undefined' && location.hostname) || '';
      var env = window.MANA_FIREBASE_ENV || (/pre|localhost|127\.0\.0\.1/.test(host) ? 'pre' : 'pro');
      return cfgs[env] || cfgs.pro || cfgs.pre || null;
    }
    return null;
  }

  var config = resolveConfig();

  // ── Internal traffic opt-out ──
  // Visit any page with ?notrack=1 once (or set localStorage 'mana-notrack')
  // to keep the owner's own sessions out of the metrics.
  try {
    if (new URLSearchParams(location.search).get('notrack') === '1') {
      localStorage.setItem('mana-notrack', '1');
    }
  } catch (e) {}

  var INTERNAL_UIDS = ['VQaLSYq64cQ8GGtCe0JbHkYFKUT2'];
  var disabled = false;
  try { disabled = localStorage.getItem('mana-notrack') === '1'; } catch (e) { disabled = false; }

  function handleErr(err) {
    var code = err && (err.code || err.message || '');
    if (code === 'permission-denied' || String(code).indexOf('Missing or insufficient permissions') !== -1) {
      disabled = true;
      return;
    }
    console.warn('[MañaTrack]', err);
  }

  // ── REST fallback (no web SDK on landing/gallery) ──
  function toFirestoreValue(v) {
    if (v === null || v === undefined) return { nullValue: null };
    if (typeof v === 'boolean') return { booleanValue: v };
    if (typeof v === 'number') {
      return Number.isInteger(v) ? { integerValue: String(v) } : { doubleValue: v };
    }
    if (typeof v === 'object') {
      var fields = {};
      Object.keys(v).forEach(function(k) { fields[k] = toFirestoreValue(v[k]); });
      return { mapValue: { fields: fields } };
    }
    return { stringValue: String(v) };
  }

  function restWrite(cfg, fields) {
    if (!cfg || !cfg.projectId || !cfg.apiKey || typeof fetch !== 'function') return;
    var url = 'https://firestore.googleapis.com/v1/projects/' + encodeURIComponent(cfg.projectId) +
      '/databases/(default)/documents/events?key=' + encodeURIComponent(cfg.apiKey);
    try {
      fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ fields: fields }),
        keepalive: true
      }).catch(function() {});
    } catch (e) {}
  }

  var hasSdk = (typeof firebase !== 'undefined') && !!config;
  var db = null;
  if (hasSdk) {
    try {
      if (!firebase.apps || !firebase.apps.length) firebase.initializeApp(config);
      db = firebase.firestore();
    } catch (e) { db = null; }
  }

  function track(name, params) {
    if (disabled) return;
    params = params || {};

    if (db) {
      try {
        var ref = db.collection('events');
        if (ref && typeof ref.add === 'function') {
          ref.add({
            name: name,
            timestamp: firebase.firestore.FieldValue.serverTimestamp(),
            params: params
          }).catch(handleErr);
          return;
        }
      } catch (e) { /* fall through to REST */ }
    }

    if (config) {
      restWrite(config, {
        name: { stringValue: name },
        timestamp: { timestampValue: new Date().toISOString() },
        params: toFirestoreValue(params)
      });
    }
  }

  // Expose globally
  window.trackEvent = track;

  // ── Flush de eventos encolados antes de cargar este script ──
  // En la galería `tracking.js` se inyecta en `requestIdleCallback`, así que un
  // «Compartir» pulsado en los primeros segundos no tenía emisor y el evento se
  // perdía (posible causa de que `share` cayera a 0 tras octubre). gallery-page.js
  // encola ahí sus eventos y esta carga los envía de una vez.
  try {
    var queued = window.__manaTrackQueue || [];
    window.__manaTrackQueue = [];
    for (var qi = 0; qi < queued.length; qi++) {
      if (queued[qi] && queued[qi].name) track(queued[qi].name, queued[qi].params || {});
    }
  } catch (e) {}

  // ── Internal traffic detection via signed-in uid ──
  if (hasSdk && firebase.auth) {
    try {
      firebase.auth().onAuthStateChanged(function(u) {
        if (u && u.uid && INTERNAL_UIDS.indexOf(u.uid) !== -1) {
          disabled = true;
          try { localStorage.setItem('mana-notrack', '1'); } catch (e) {}
        }
      });
    } catch (e) {}
  }

  // ── 0. Approximate location (IP → country/city) ──
  // Solo se guarda país, ciudad, coords redondeadas a nivel ciudad y la hora
  // local de conexión. Nunca se almacena la IP. Si el servicio falla, el
  // evento se registra sin ubicación.
  function roundCoord(n) {
    var v = Number(n);
    if (!isFinite(v)) return null;
    return Math.round(v * 100) / 100;
  }

  function localTime(date) {
    return String(date.getHours()).padStart(2, '0') + ':' + String(date.getMinutes()).padStart(2, '0');
  }

  // ── Señales de automatización y navegador ──
  // No se guarda el user-agent completo (dato cuasi-identificativo y ruidoso):
  // solo derivados que permiten separar lectores reales de bots en el informe.
  var AUTOMATION_UA = /headlesschrome|phantomjs|puppeteer|playwright|selenium|webdriver|curl\/|wget\/|python-requests|python-urllib|go-http-client|node-fetch|axios\/|scrapy|googlebot|bingbot|yandexbot|baiduspider|duckduckbot|semrushbot|ahrefsbot|mj12bot|petalbot|gptbot|claudebot|ccbot|applebot|facebookexternalhit|twitterbot|linkedinbot|slackbot|telegrambot|whatsapp\//i;

  function browserFamily(ua) {
    if (/Edg\//.test(ua)) return 'Edge';
    if (/OPR\/|Opera/.test(ua)) return 'Opera';
    if (/SamsungBrowser/.test(ua)) return 'Samsung';
    if (/Firefox\/|FxiOS/.test(ua)) return 'Firefox';
    if (/CriOS|Chrome\//.test(ua)) return 'Chrome';
    if (/Safari\//.test(ua)) return 'Safari';
    return 'Other';
  }

  function userAgentSignals() {
    var nav = typeof navigator !== 'undefined' ? navigator : {};
    var ua = String(nav.userAgent || '');
    return {
      webdriver: nav.webdriver === true,
      headless: AUTOMATION_UA.test(ua),
      mobile: /Mobi|Android|iPhone|iPad|iPod/i.test(ua),
      browser: browserFamily(ua)
    };
  }

  function fetchApproxLocation() {
    if (typeof fetch !== 'function') return Promise.resolve(null);
    var controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
    var timer = controller ? setTimeout(function() { controller.abort(); }, 4000) : null;
    return fetch('https://ipwho.is/', controller ? { signal: controller.signal } : undefined)
      .then(function(res) { return res.ok ? res.json() : null; })
      .then(function(data) {
        if (timer) clearTimeout(timer);
        if (!data || data.success === false) return null;
        if (typeof data.latitude !== 'number' || typeof data.longitude !== 'number') return null;
        var city = (data.city || '').trim();
        var country = (data.country || '').trim();
        if (!city && !country) return null;
        var conn = data.connection && typeof data.connection === 'object' ? data.connection : {};
        var sec = data.security && typeof data.security === 'object' ? data.security : {};
        var loc = {
          country: country,
          city: city,
          lat: roundCoord(data.latitude),
          lng: roundCoord(data.longitude),
          time: localTime(new Date())
        };
        // Red, no persona: ASN y organización permiten detectar centros de datos
        // (el +124,9 % de noviembre era casi todo directo). Nunca se guarda la IP.
        if (conn.asn !== undefined && conn.asn !== null && conn.asn !== '') {
          var asn = Number(conn.asn);
          if (isFinite(asn) && asn > 0) loc.asn = Math.round(asn);
        }
        if (conn.org) loc.org = String(conn.org).slice(0, 80);
        if (sec.hosting === true) loc.hosting = true;
        if (sec.proxy === true) loc.proxy = true;
        if (sec.vpn === true) loc.vpn = true;
        if (sec.tor === true) loc.tor = true;
        return loc;
      })
      .catch(function() {
        if (timer) clearTimeout(timer);
        return null;
      });
  }

  // ── 1. Session start (now with page + referrer) ──
  fetchApproxLocation().then(function(loc) {
    var params = {
      path: location.pathname + location.search,
      referrer: document.referrer || '',
      lang: (document.documentElement && document.documentElement.lang) || '',
      title: document.title || '',
      ua: userAgentSignals()
    };
    // News: enriquece el evento para poder medir visitas por artículo y mapa.
    // Los artículos declaran data-page-type="news", data-slug y data-map-slug;
    // los índices usan data-page-type="news_index". Así funciona también con
    // URLs limpias en la raíz (/<slug>/ y /en/<slug>/).
    try {
      var rootEl = document.documentElement;
      var pageType = rootEl.getAttribute('data-page-type') || '';
      if (pageType === 'news' || pageType === 'news_index') {
        params.contentType = pageType;
        params.lang = rootEl.getAttribute('lang') || params.lang;
        var pageSlug = rootEl.getAttribute('data-slug') || '';
        if (pageSlug) params.slug = pageSlug;
        var dataMap = rootEl.getAttribute('data-map-slug') || '';
        if (dataMap) {
          params.mapSlug = dataMap;
        } else {
          var iframe = document.querySelector('iframe[src*="/map/?gallery="]') ||
            document.querySelector('iframe[src*="gallery="]');
          if (iframe) {
            var raw = iframe.getAttribute('src') || '';
            var query = raw.split('?')[1] || '';
            var mapSlug = new URLSearchParams(query).get('gallery');
            if (mapSlug) params.mapSlug = mapSlug;
          }
        }
      } else {
        // Compatibilidad con URLs antiguas /blog/... que aún lleguen por enlaces.
        var legacy = location.pathname.match(/^\/(en\/)?blog\/([^/]+)\/?(?:index\.html)?$/);
        if (legacy) {
          params.contentType = 'news';
          params.slug = legacy[2];
          params.lang = legacy[1] ? 'en' : 'es';
        }
      }
    } catch (e) {}
    if (loc) params.location = loc;
    track('sessionstart', params);
  });

  // ── 2. Export — wrap exportAs ──
  if (typeof exportAs === 'function') {
    var _exp = exportAs;
    window.exportAs = function(fmt) {
      track('export', { format: fmt });
      return _exp(fmt);
    };
  }

  // ── 3. Features drawn ──
  if (typeof map !== 'undefined') {
    map.on('draw:created', function(e) {
      track('featuredrawn', { tool: e.layerType || 'unknown' });
    });
  }

  var _ptActive = false;
  if (typeof setTool === 'function') {
    var _st = setTool;
    window.setTool = function(t) {
      _ptActive = (t === 'point');
      return _st(t);
    };
  }
  if (typeof drawnItems !== 'undefined') {
    drawnItems.on('layeradd', function(e) {
      if (_ptActive && !window.chatBusy && e.layer instanceof L.Marker && !e.layer._manaGroupId) {
        _ptActive = false;
        track('featuredrawn', { tool: 'point' });
      }
    });
  }

  // ── 4. Chat messages — wrap sendMsg ──
  if (typeof sendMsg === 'function') {
    var _sm = sendMsg;
    window.sendMsg = function() {
      var p = 'local';
      try { if (hasAIKey()) p = manaSettings().provider || 'openai'; } catch(e) {}
      track('chatmessage', { provider: p });
      return _sm();
    };
    var btn = document.getElementById('chat-send');
    if (btn) btn.onclick = window.sendMsg;
  }

  // ── 5. Article → map clicks (News) ──
  // News es la única señal de tráfico atribuible, pero hasta ahora no se sabía
  // si el lector seguía al mapa: el informe mensual solo veía la visita a la
  // landing y no podía calcular la conversión artículo→mapa. Este bloque mide
  // el clic en cualquiera de los enlaces al mapa del artículo (ficha
  // /gallery/<slug>/, visor /gallery/?slug=<slug> y pantalla completa
  // /map/?gallery=<slug>), con el artículo, el destino, el tipo y la colocación
  // del enlace. No viaja texto del artículo ni nada que identifique al lector.
  (function () {
    var root = document.documentElement;
    if (!root || root.getAttribute('data-page-type') !== 'news') return;
    var articleSlug = root.getAttribute('data-slug') || '';
    if (!articleSlug) return;
    var articleMap = root.getAttribute('data-map-slug') || '';
    var articleLang = root.getAttribute('lang') || '';
    var CANONICAL_HOSTS = /^(xn--maa-8ma\.com|www\.xn--maa-8ma\.com)$/i;

    function optedOut() {
      try { return localStorage.getItem('mana-notrack') === '1'; } catch (e) { return false; }
    }

    function isOwnUrl(url) {
      if (url.origin === window.location.origin) return true;
      // El CTA de «Pantalla completa» de los artículos apunta al dominio
      // canónico en absoluto; en predeploy y previews el origen es otro y el
      // clic también es artículo→mapa.
      return CANONICAL_HOSTS.test(url.hostname);
    }

    // Solo cuentan los destinos que son el mapa del artículo o una ficha de
    // mapa del sitio: la landing canónica, el visor de la galería y la
    // pantalla completa del visor. `kind` permite separar las tres rutas.
    function mapTarget(href) {
      if (!href) return null;
      var url;
      try { url = new URL(href, window.location.href); } catch (e) { return null; }
      if (!isOwnUrl(url)) return null;
      var path = url.pathname.replace(/index\.html$/, '');
      var slug = '';
      var kind = '';
      var landing = path.match(/^\/gallery\/([^/]+)\/$/);
      if (landing) {
        slug = landing[1];
        kind = 'landing';
      } else if (path === '/gallery/' || path === '/gallery') {
        slug = url.searchParams.get('slug') || '';
        kind = 'gallery_view';
      } else if ((path === '/map/' || path === '/map') && url.searchParams.get('gallery')) {
        slug = url.searchParams.get('gallery');
        kind = 'map_view';
      }
      if (!slug) return null;
      try { slug = decodeURIComponent(slug); } catch (e) {}
      return { slug: slug, kind: kind };
    }

    // El mapa embebido (`.map-help`), el CTA de cuerpo (`.map-cta`), las
    // fuentes y los enlaces repartidos por el texto permiten saber qué
    // colocación convierte.
    function placementFor(anchor) {
      if (!anchor.closest) return 'body';
      if (anchor.closest('.map-help') || anchor.closest('.map-embed')) return 'map_embed';
      if (anchor.closest('.map-cta')) return 'body_cta';
      if (anchor.closest('.sources')) return 'sources';
      if (anchor.closest('.cta')) return 'cta';
      return 'body';
    }

    document.addEventListener('click', function (event) {
      var node = event.target;
      var anchor = node && node.closest ? node.closest('a[href]') : null;
      if (!anchor) return;
      var target = mapTarget(anchor.getAttribute('href'));
      if (!target) return;
      if (optedOut()) return;
      if (typeof window.trackEvent !== 'function') return;
      try {
        window.trackEvent('article_map_click', {
          slug: articleSlug,
          mapSlug: articleMap,
          target: target.slug,
          kind: target.kind,
          placement: placementFor(anchor),
          lang: articleLang,
          matchesArticle: target.slug === articleMap
        });
      } catch (e) { /* medición best-effort */ }
    }, true);
  })();
})();
