import type { ExtensionConfig, GeneratedFile, ShortcutPreset } from '../types';

function getShortcutMapping(preset: ShortcutPreset): { default: string; mac: string } {
  switch (preset) {
    case 'Alt+Shift+S':
      return { default: 'Alt+Shift+S', mac: 'MacCtrl+Shift+S' };
    case 'Ctrl+Shift+Y':
      return { default: 'Ctrl+Shift+Y', mac: 'Command+Shift+Y' };
    case 'Ctrl+Shift+E':
    default:
      return { default: 'Ctrl+Shift+E', mac: 'Command+Shift+E' };
  }
}

function slugifyName(name: string): string {
  return (
    name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '') || 'pagerelay-collector'
  );
}

function safeJson(value: unknown, indent = 2): string {
  return JSON.stringify(value, null, indent);
}

function escapeHtml(raw: string): string {
  return String(raw || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export const DEFAULT_EXTENSION_VERSION = '0.1.0';
export const DEFAULT_FIREFOX_ADDON_ID = '{8f4aa1fc-c71a-43ef-a9be-029bd2880683}';

export function normalizeExtensionVersion(raw?: string): string {
  const trimmed = String(raw || '').trim();
  if (/^\d+(\.\d+){0,3}$/.test(trimmed)) {
    return trimmed;
  }
  return DEFAULT_EXTENSION_VERSION;
}

export function isValidFirefoxAddonId(raw: string): boolean {
  const trimmed = String(raw || '').trim();
  if (!trimmed) return false;
  if (/^\{[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}\}$/.test(trimmed)) {
    return true;
  }
  if (/^[a-zA-Z0-9-._]*@[a-zA-Z0-9-._]+\.[a-zA-Z]{2,}$/.test(trimmed)) {
    return !/\.local$/i.test(trimmed);
  }
  return false;
}

export function getEffectiveFirefoxAddonId(config: ExtensionConfig): string {
  const custom = String(config.firefoxAddonId || '').trim();
  if (custom && isValidFirefoxAddonId(custom)) return custom;
  return DEFAULT_FIREFOX_ADDON_ID;
}

export function hasOutboundEndpointsEnabled(config: ExtensionConfig): boolean {
  if (config.googleSheetsEnabled) return true;
  return config.urlRules.some(
    (rule) => rule.enabled && rule.filters.some((flt) => flt.enabled && Boolean(flt.webhook?.enabled))
  );
}

export function getEffectiveFirefoxDataCollection(
  _config?: ExtensionConfig
): 'websiteContent' {
  return 'websiteContent';
}

function generateManifest(config: ExtensionConfig): string {
  const rulePatterns = config.urlRules
    .map((u) => u.urlPattern.trim())
    .filter((p) => p.length > 0);
  const contentHostPatterns = config.allowAllHostsPermission
    ? ['<all_urls>']
    : rulePatterns.length > 0
      ? Array.from(new Set(rulePatterns))
      : ['<all_urls>'];

  const hostPermissions = [...contentHostPatterns];
  if (!config.allowAllHostsPermission) {
    if (config.googleSheetsEnabled) {
      for (const pattern of [
        'https://script.google.com/*',
        'https://script.googleusercontent.com/*',
      ]) {
        if (!hostPermissions.includes(pattern)) hostPermissions.push(pattern);
      }
    }
    for (const rule of config.urlRules) {
      for (const flt of rule.filters) {
        const whUrl = flt.webhook?.enabled ? flt.webhook.url.trim() : '';
        if (!whUrl || !/^https:\/\//i.test(whUrl)) continue;
        try {
          const originPattern = new URL(whUrl).origin + '/*';
          if (!hostPermissions.includes(originPattern)) {
            hostPermissions.push(originPattern);
          }
        } catch {
          // Invalid URL ignored here; validated in UI/options/runtime
        }
      }
    }
  }

  const permissions = ['activeTab', 'storage', 'notifications', 'downloads'];
  if (config.contextMenuEnabled) permissions.push('contextMenus');

  const isFirefox = config.targetBrowser === 'firefox';
  const outboundEnabled = hasOutboundEndpointsEnabled(config);
  const defaultDescription = outboundEnabled
    ? 'Passively collects data by URL and filter, exporting grouped ZIP archives or posting to user-configured endpoints on request.'
    : 'Passively collects data by URL and filter across multiple tabs, exporting grouped files in a ZIP archive on request.';

  const manifest: Record<string, unknown> = {
    manifest_version: 3,
    name: config.extensionName.trim() || 'PageRelay Collector',
    version: normalizeExtensionVersion(config.extensionVersion),
    description: config.extensionDescription.trim() || defaultDescription,
    permissions,
    host_permissions: hostPermissions,
    background: isFirefox
      ? {
          scripts: ['background.js'],
        }
      : {
          service_worker: 'background.js',
        },
    action: {
      default_title: config.extensionName.trim() || 'PageRelay Collector',
      default_popup: 'popup.html',
      default_icon: {
        '16': 'icons/icon-16.png',
        '48': 'icons/icon-48.png',
        '128': 'icons/icon-128.png',
      },
    },
    icons: {
      '16': 'icons/icon-16.png',
      '48': 'icons/icon-48.png',
      '128': 'icons/icon-128.png',
    },
    options_ui: {
      page: 'options.html',
      open_in_tab: true,
    },
    content_scripts: [
      {
        matches: contentHostPatterns,
        js: ['interceptor.js'],
        run_at: 'document_start',
        world: 'MAIN',
      },
      {
        matches: contentHostPatterns,
        js: ['content.js'],
        run_at: 'document_idle',
      },
    ],
    commands: {
      'download-zip': {
        suggested_key: getShortcutMapping(config.shortcutKey),
        description: 'Download all collected URL/filter data as a grouped ZIP archive',
      },
    },
  };

  if (isFirefox) {
    const dataCollection = getEffectiveFirefoxDataCollection(config);
    manifest.browser_specific_settings = {
      gecko: {
        id: getEffectiveFirefoxAddonId(config),
        strict_min_version: '140.0',
        data_collection_permissions: {
          required: [dataCollection],
        },
      },
      gecko_android: {
        strict_min_version: '142.0',
      },
    };
  }

  return safeJson(manifest);
}

function generateInterceptorJs(): string {
  return `// PageRelay MAIN-world passive response observer (Fetch + XMLHttpRequest)
// Strictly read-only: never sends, retries, or modifies requests to any website.
(function () {
  if (window.__pagerelayInterceptorInstalled) return;
  window.__pagerelayInterceptorInstalled = true;

  function forwardPayload(url, data, source) {
    try {
      window.postMessage(
        {
          type: 'PAGERELAY_NETWORK_PAYLOAD',
          payload: {
            url: String(url || ''),
            source,
            capturedAt: new Date().toISOString(),
            data,
          },
        },
        window.location.origin
      );
    } catch (_) {
      // Ignore unserializable objects
    }
  }

  const nativeFetch = window.fetch;
  if (typeof nativeFetch === 'function') {
    window.fetch = async function (...args) {
      const response = await nativeFetch.apply(this, args);
      try {
        const reqUrl = typeof args[0] === 'string' ? args[0] : (args[0] && args[0].url) || '';
        const contentType = response.headers ? response.headers.get('content-type') || '' : '';
        if (!contentType || contentType.toLowerCase().includes('json')) {
          response
            .clone()
            .json()
            .then((json) => forwardPayload(reqUrl, json, 'fetch'))
            .catch(() => {});
        }
      } catch (_) {}
      return response;
    };
  }

  const nativeOpen = XMLHttpRequest.prototype.open;
  const nativeSend = XMLHttpRequest.prototype.send;

  XMLHttpRequest.prototype.open = function (method, url, ...rest) {
    this.__pagerelayUrl = String(url || '');
    return nativeOpen.call(this, method, url, ...rest);
  };

  XMLHttpRequest.prototype.send = function (...args) {
    this.addEventListener('load', function () {
      try {
        const contentType = this.getResponseHeader('content-type') || '';
        if (!contentType || contentType.toLowerCase().includes('json')) {
          const text = typeof this.responseText === 'string' ? this.responseText : '';
          if (text && (text.trim().startsWith('{') || text.trim().startsWith('['))) {
            forwardPayload(this.__pagerelayUrl, JSON.parse(text), 'xhr');
          }
        }
      } catch (_) {}
    });
    return nativeSend.apply(this, args);
  };
})();
`;
}

function generateContentJs(config: ExtensionConfig): string {
  const defaultGlobals = {
    minCaptureIntervalMs: config.minCaptureIntervalMs,
  };

  return `// PageRelay Content Script — Multi-URL, Multi-Filter Passive Collector
// Strictly passive: never scrolls, clicks buttons, or sends requests to the website.
(function () {
  if (window.__pagerelayContentLoaded) return;
  window.__pagerelayContentLoaded = true;

  const ext = typeof browser !== 'undefined' ? browser : chrome;
  const DEFAULT_RULES = ${safeJson(config.urlRules)};
  const DEFAULT_GLOBALS = ${safeJson(defaultGlobals)};

  let urlRules = DEFAULT_RULES;
  let globals = { ...DEFAULT_GLOBALS };
  let paused = false;
  let lastDomCaptureAt = 0;
  let settleTimer = null;

  function cleanText(raw) {
    return String(raw || '').replace(/\\s+/g, ' ').trim();
  }

  function patternToRegExp(pattern) {
    const trimmed = String(pattern || '').trim();
    if (!trimmed) return null;
    const escaped = trimmed.replace(/[.+?^\${}()|[\\]\\\\]/g, '\\\\$&').replace(/\\*/g, '.*');
    try {
      return new RegExp('^' + escaped + '$', 'i');
    } catch (_) {
      return null;
    }
  }

  function getMatchingUrlRules(href) {
    return (urlRules || []).filter((rule) => {
      if (!rule || rule.enabled === false) return false;
      const re = patternToRegExp(rule.urlPattern);
      if (re && re.test(href)) return true;
      return String(rule.urlPattern || '').trim() !== '' &&
        !String(rule.urlPattern).includes('*') &&
        href.toLowerCase().includes(String(rule.urlPattern).toLowerCase());
    });
  }

  async function hydrateState() {
    try {
      const stored = await ext.storage.local.get([
        'pagerelayRules',
        'pagerelayGlobals',
        'pagerelayPaused',
      ]);
      urlRules = Array.isArray(stored.pagerelayRules) ? stored.pagerelayRules : DEFAULT_RULES;
      globals = { ...DEFAULT_GLOBALS, ...(stored.pagerelayGlobals || {}) };
      paused = Boolean(stored.pagerelayPaused);
    } catch (_) {}
  }

  ext.storage.onChanged.addListener((changes, area) => {
    if (area !== 'local') return;
    if (changes.pagerelayRules && Array.isArray(changes.pagerelayRules.newValue)) {
      urlRules = changes.pagerelayRules.newValue;
    }
    if (changes.pagerelayGlobals && changes.pagerelayGlobals.newValue) {
      globals = { ...DEFAULT_GLOBALS, ...changes.pagerelayGlobals.newValue };
    }
    if (changes.pagerelayPaused) {
      paused = Boolean(changes.pagerelayPaused.newValue);
    }
  });

  function flattenObject(input, prefix = '', depth = 0) {
    const out = {};
    if (depth > 3 || !input || typeof input !== 'object') return out;
    for (const [key, value] of Object.entries(input)) {
      const col = prefix ? prefix + '.' + key : key;
      if (value === null || value === undefined) {
        out[col] = '';
      } else if (Array.isArray(value)) {
        if (value.every((v) => v === null || typeof v !== 'object')) {
          out[col] = value.map(String).join(' | ');
        } else {
          out[col] = JSON.stringify(value);
        }
      } else if (typeof value === 'object') {
        Object.assign(out, flattenObject(value, col, depth + 1));
      } else {
        out[col] = String(value);
      }
    }
    return out;
  }

  function findBestRecordArray(node, depth = 0) {
    if (depth > 6 || !node || typeof node !== 'object') return [];
    if (Array.isArray(node)) {
      const objects = node.filter((x) => x && typeof x === 'object' && !Array.isArray(x));
      if (objects.length >= 2) return objects;
    }
    let best = [];
    for (const val of Object.values(node)) {
      const candidate = findBestRecordArray(val, depth + 1);
      if (candidate.length > best.length) best = candidate;
    }
    return best;
  }

  function extractFromSingleJson(data) {
    const records = findBestRecordArray(data);
    if (records.length > 0) return records.map((r) => flattenObject(r));
    if (data && typeof data === 'object' && !Array.isArray(data)) return [flattenObject(data)];
    return [];
  }

  function extractEmbeddedJson() {
    const scripts = Array.from(
      document.querySelectorAll('script[type="application/ld+json"], script#__NEXT_DATA__')
    );
    let bestRows = [];
    for (const s of scripts) {
      try {
        const parsed = JSON.parse(s.textContent || '');
        const records = findBestRecordArray(parsed);
        if (records.length > bestRows.length) {
          bestRows = records.map((r) => flattenObject(r));
        }
      } catch (_) {}
    }
    return bestRows;
  }

  function extractBestTable() {
    const tables = Array.from(document.querySelectorAll('table'));
    let bestRows = [];
    for (const table of tables) {
      const trs = Array.from(table.querySelectorAll('tr'));
      if (trs.length < 2) continue;
      const headers = Array.from(trs[0].querySelectorAll('th, td')).map(
        (el, idx) => cleanText(el.textContent) || 'column_' + (idx + 1)
      );
      const mapped = trs
        .slice(1)
        .filter((tr) => tr.querySelectorAll('td, th').length > 0)
        .map((tr) => {
          const cells = Array.from(tr.querySelectorAll('td, th'));
          const row = {};
          headers.forEach((col, i) => {
            row[col] = cleanText(cells[i] && cells[i].textContent);
          });
          return row;
        });
      if (mapped.length > bestRows.length) bestRows = mapped;
    }
    return bestRows;
  }

  function extractRepeatingCards() {
    const containers = Array.from(document.querySelectorAll('body *')).filter(
      (el) => el.children.length >= 3 && el.children.length <= 250
    );

    let bestGroup = [];
    let bestScore = 0;

    for (const parent of containers) {
      const groups = new Map();
      for (const child of Array.from(parent.children)) {
        const tag = child.tagName.toLowerCase();
        if (['script', 'style', 'br', 'hr', 'option', 'meta', 'link'].includes(tag)) continue;
        const cls = Array.from(child.classList).sort().slice(0, 2).join('.');
        const sig = tag + (cls ? '.' + cls : '');
        const list = groups.get(sig) || [];
        list.push(child);
        groups.set(sig, list);
      }
      for (const group of groups.values()) {
        if (group.length < 3) continue;
        const avgLen =
          group.reduce((sum, el) => sum + cleanText(el.textContent).length, 0) / group.length;
        if (avgLen < 8) continue;
        const leaves = group[0].querySelectorAll('h1,h2,h3,h4,p,span,a,time,strong').length;
        const score = group.length * Math.max(1, Math.min(leaves, 8));
        if (score > bestScore) {
          bestScore = score;
          bestGroup = group;
        }
      }
    }

    if (bestGroup.length === 0) return [];

    return bestGroup.map((item) => {
      const row = {};
      const leaves = Array.from(
        item.querySelectorAll('h1, h2, h3, h4, p, span, time, strong, li')
      ).filter((el) => el.children.length === 0 && cleanText(el.textContent).length > 0);

      const counts = new Map();
      leaves.slice(0, 12).forEach((el, idx) => {
        const rawKey =
          el.getAttribute('data-field') ||
          (typeof el.className === 'string' && el.className.trim()
            ? el.className.trim().split(/\\s+/)[0]
            : '') ||
          (idx === 0 && /^H[1-4]$/.test(el.tagName) ? 'title' : 'field_' + (idx + 1));
        const key = rawKey.replace(/[^a-zA-Z0-9_]/g, '_').toLowerCase() || 'field_' + (idx + 1);
        const n = (counts.get(key) || 0) + 1;
        counts.set(key, n);
        row[n > 1 ? key + '_' + n : key] = cleanText(el.textContent);
      });
      const anchor = item.querySelector('a[href]');
      if (anchor) row.link = anchor.href || anchor.getAttribute('href') || '';
      return row;
    });
  }

  function applyFieldRegex(rawValue, pattern, errors) {
    const trimmed = String(pattern || '').trim();
    if (!trimmed || !rawValue) return rawValue;
    try {
      const match = String(rawValue).match(new RegExp(trimmed));
      if (!match) return '';
      const captured = match.slice(1).find((group) => group !== undefined);
      return String(captured !== undefined ? captured : match[0] || '').trim();
    } catch (err) {
      if (errors) errors.push('Invalid regex "' + trimmed + '": ' + ((err && err.message) || String(err)));
      return rawValue;
    }
  }

  function readFieldFromElement(target, f, errors) {
    if (!target) return '';
    let rawVal = '';
    if (f.attribute === 'href') {
      rawVal = target.href || target.getAttribute('href') || '';
    } else if (f.attribute === 'src') {
      rawVal = target.src || target.getAttribute('src') || '';
    } else if (f.attribute === 'value') {
      rawVal = target.value || target.getAttribute('value') || '';
    } else if (f.attribute === 'attr') {
      const attrName = String(f.attributeName || '').trim();
      rawVal = attrName ? target.getAttribute(attrName) || '' : '';
    } else {
      rawVal = cleanText(target.textContent);
    }
    return applyFieldRegex(rawVal, f.regex, errors);
  }

  function extractWithSelectors(rowSelector, fields, errors) {
    if (!rowSelector || !String(rowSelector).trim()) {
      if (errors) errors.push('Row selector is empty.');
      return [];
    }
    let items = [];
    try {
      items = Array.from(document.querySelectorAll(String(rowSelector).trim()));
    } catch (err) {
      if (errors) errors.push('Invalid row selector "' + rowSelector + '": ' + ((err && err.message) || String(err)));
      return [];
    }
    const pageValues = new Map();
    if (Array.isArray(fields)) {
      fields.forEach((f) => {
        if (f && f.scope === 'page') {
          let target = document.documentElement;
          if (f.selector && f.selector.trim()) {
            try {
              target = document.querySelector(f.selector.trim());
            } catch (err) {
              if (errors) {
                errors.push(
                  'Invalid page selector for "' + (f.column || 'field') + '": ' + ((err && err.message) || String(err))
                );
              }
              target = null;
            }
          }
          pageValues.set(f.id || f.column, readFieldFromElement(target, f, errors));
        }
      });
    }
    const badRowSelectors = new Set();
    return items.map((item) => {
      const row = {};
      if (!fields || fields.length === 0) {
        row.text = cleanText(item.textContent);
        const anchor = item.querySelector('a[href]');
        if (anchor) row.link = anchor.href || anchor.getAttribute('href') || '';
        return row;
      }
      fields.forEach((f) => {
        const col = f.column || 'field';
        if (f.scope === 'page') {
          row[col] = pageValues.get(f.id || f.column) || '';
          return;
        }
        let target = item;
        if (f.selector && f.selector.trim()) {
          try {
            target = item.querySelector(f.selector.trim());
          } catch (err) {
            if (errors && !badRowSelectors.has(col)) {
              badRowSelectors.add(col);
              errors.push('Invalid selector for "' + col + '": ' + ((err && err.message) || String(err)));
            }
            target = null;
          }
        }
        row[col] = readFieldFromElement(target, f, errors);
      });
      return row;
    });
  }

  function sendFilterBatch(rule, filter, strategyUsed, rows) {
    if (paused || !rows || rows.length === 0) return;
    try {
      const maybePromise = ext.runtime.sendMessage({
        type: 'PAGERELAY_COLLECT',
        batch: {
          urlRuleId: rule.id,
          urlRuleName: rule.name || rule.id,
          filterId: filter.id,
          filterName: filter.name || 'Filter',
          sheetName: filter.sheetName || '',
          outputFormat: filter.outputFormat || 'csv',
          delimiter: filter.delimiter || ',',
          includeBom: Boolean(filter.includeBom),
          deduplicateRows: filter.deduplicateRows !== false,
          keyColumns: filter.keyColumns || '',
          replaceMissingRows: filter.replaceMissingRows !== false,
          pageColumns: Array.isArray(filter.fields)
            ? filter.fields
                .filter((f) => f && f.scope === 'page')
                .map((f) => f.column || 'field')
            : [],
          strategyUsed,
          rows,
        },
      });
      if (maybePromise && typeof maybePromise.then === 'function') {
        maybePromise
          .then((res) => {
            if (res && res.ok === false && res.error) {
              console.error('[PageRelay] Failed to store batch:', res.error);
            }
          })
          .catch((err) => {
            console.warn('[PageRelay] Failed to send batch:', (err && err.message) || err);
          });
      }
    } catch (err) {
      console.warn('[PageRelay] Could not send batch:', (err && err.message) || err);
    }
  }

  function captureDomForMatchingRules(force) {
    if (paused) return { rowCount: 0, matchedRules: 0, paused: true };
    const now = Date.now();
    const minInterval = Math.max(300, Number(globals.minCaptureIntervalMs) || 1500);
    if (!force && now - lastDomCaptureAt < minInterval) {
      if (!settleTimer) {
        settleTimer = setTimeout(() => {
          settleTimer = null;
          captureDomForMatchingRules(false);
        }, minInterval - (now - lastDomCaptureAt) + 25);
      }
      return { rowCount: 0, matchedRules: 0, throttled: true };
    }

    const matchingRules = getMatchingUrlRules(window.location.href);
    if (matchingRules.length === 0) return { rowCount: 0, matchedRules: 0, errors: [] };
    lastDomCaptureAt = now;
    let totalSent = 0;
    let sampleRow = null;
    const errors = [];

    // Cache DOM heuristics once per snapshot across all matching filters
    let cachedTable = null;
    let cachedEmbedded = null;
    let cachedCards = null;

    for (const rule of matchingRules) {
      for (const filter of rule.filters || []) {
        if (!filter || filter.enabled === false) continue;
        if (filter.strategy === 'network') continue;

        if (filter.strategy === 'selector') {
          const filterErrors = [];
          const rows = extractWithSelectors(filter.rowSelector, filter.fields, filterErrors);
          filterErrors.forEach((msg) => {
            if (errors.length < 5 && !errors.includes(msg)) errors.push(msg);
          });
          if (rows.length > 0) {
            if (!sampleRow) sampleRow = rows[0];
            totalSent += rows.length;
            sendFilterBatch(rule, filter, 'CSS Selector (' + filter.rowSelector + ')', rows);
          }
          continue;
        }

        if (cachedTable === null) cachedTable = extractBestTable();
        if (cachedCards === null) cachedCards = extractRepeatingCards();

        if (filter.strategy === 'dom') {
          if (cachedTable.length >= cachedCards.length && cachedTable.length > 0) {
            if (!sampleRow) sampleRow = cachedTable[0];
            totalSent += cachedTable.length;
            sendFilterBatch(rule, filter, 'DOM Table', cachedTable);
          } else if (cachedCards.length > 0) {
            if (!sampleRow) sampleRow = cachedCards[0];
            totalSent += cachedCards.length;
            sendFilterBatch(rule, filter, 'Repeating DOM Cards', cachedCards);
          }
          continue;
        }

        // auto strategy DOM layers
        if (cachedEmbedded === null) cachedEmbedded = extractEmbeddedJson();
        if (cachedTable.length > 0) {
          if (!sampleRow) sampleRow = cachedTable[0];
          totalSent += cachedTable.length;
          sendFilterBatch(rule, filter, 'DOM Table', cachedTable);
        } else if (cachedEmbedded.length > 0) {
          if (!sampleRow) sampleRow = cachedEmbedded[0];
          totalSent += cachedEmbedded.length;
          sendFilterBatch(rule, filter, 'Embedded JSON', cachedEmbedded);
        } else if (cachedCards.length > 0) {
          if (!sampleRow) sampleRow = cachedCards[0];
          totalSent += cachedCards.length;
          sendFilterBatch(rule, filter, 'Repeating DOM Cards', cachedCards);
        }
      }
    }
    return { rowCount: totalSent, matchedRules: matchingRules.length, sampleRow, errors };
  }

  function scheduleDomCapture() {
    if (paused) return;
    const matchingRules = getMatchingUrlRules(window.location.href);
    if (matchingRules.length === 0) return;
    if (settleTimer) return; // Never starve capture on continuously mutating pages

    let minDelay = 700;
    for (const rule of matchingRules) {
      for (const filter of rule.filters || []) {
        if (filter && filter.enabled !== false && filter.strategy !== 'network') {
          minDelay = Math.min(minDelay, Math.max(250, Number(filter.settleDelayMs) || 700));
        }
      }
    }
    settleTimer = setTimeout(() => {
      settleTimer = null;
      captureDomForMatchingRules(false);
    }, minDelay);
  }

  // Receive passive Fetch/XHR payloads and dispatch to every matching URL/filter
  window.addEventListener('message', (event) => {
    if (event.source !== window || event.origin !== window.location.origin) return;
    if (!event.data || event.data.type !== 'PAGERELAY_NETWORK_PAYLOAD') return;
    if (paused) return;
    const entry = event.data.payload;
    if (!entry) return;

    const matchingRules = getMatchingUrlRules(window.location.href);
    if (matchingRules.length === 0) return;

    let cachedRows = null;
    for (const rule of matchingRules) {
      for (const filter of rule.filters || []) {
        if (!filter || filter.enabled === false) continue;
        if (filter.strategy !== 'auto' && filter.strategy !== 'network') continue;
        if (filter.networkUrlFilter && !String(entry.url || '').includes(filter.networkUrlFilter)) {
          continue;
        }
        if (cachedRows === null) cachedRows = extractFromSingleJson(entry.data);
        if (cachedRows.length > 0) {
          sendFilterBatch(rule, filter, 'Network JSON (' + entry.source + ')', cachedRows);
        }
      }
    }
  });

  const observer = new MutationObserver(() => {
    scheduleDomCapture();
  });

  hydrateState().then(() => {
    if (document.body || document.documentElement) {
      observer.observe(document.body || document.documentElement, {
        childList: true,
        subtree: true,
        characterData: true,
      });
    }
    scheduleDomCapture();
  });

  function startElementPicker() {
    let hovered = null;
    const overlay = document.createElement('div');
    overlay.style.cssText =
      'position:fixed;pointer-events:none;z-index:2147483647;border:2px solid #1d4ed8;background:rgba(29,78,216,0.12);border-radius:4px;transition:all 60ms ease;';
    document.body.appendChild(overlay);

    const hint = document.createElement('div');
    hint.textContent = 'PageRelay Picker: Click any repeating row to add a selector filter (Esc to cancel)';
    hint.style.cssText =
      'position:fixed;top:16px;left:50%;transform:translateX(-50%);z-index:2147483647;background:#0f172a;color:#fff;font:600 12px/1 system-ui,sans-serif;padding:10px 16px;border-radius:8px;box-shadow:0 8px 24px rgba(0,0,0,0.2);';
    document.body.appendChild(hint);

    function computeSelector(el) {
      const classes = Array.from(el.classList || []).filter((c) => !/hover|active|focus/.test(c));
      if (classes.length > 0) return el.tagName.toLowerCase() + '.' + classes.slice(0, 2).join('.');
      const parent = el.parentElement;
      if (parent && parent.classList && parent.classList.length > 0) {
        return parent.tagName.toLowerCase() + '.' + parent.classList[0] + ' > ' + el.tagName.toLowerCase();
      }
      return el.tagName.toLowerCase();
    }

    function cleanup() {
      document.removeEventListener('mousemove', onMove, true);
      document.removeEventListener('click', onClick, true);
      document.removeEventListener('keydown', onKey, true);
      overlay.remove();
      hint.remove();
    }

    function onMove(e) {
      const target = e.target;
      if (!target || target === overlay || target === hint) return;
      hovered = target;
      const rect = target.getBoundingClientRect();
      overlay.style.top = rect.top + 'px';
      overlay.style.left = rect.left + 'px';
      overlay.style.width = rect.width + 'px';
      overlay.style.height = rect.height + 'px';
    }

    async function onClick(e) {
      e.preventDefault();
      e.stopPropagation();
      if (hovered) {
        const selector = computeSelector(hovered);
        const matchCount = document.querySelectorAll(selector).length;
        const stored = await ext.storage.local.get(['pagerelayRules']);
        const rules = Array.isArray(stored.pagerelayRules) ? [...stored.pagerelayRules] : [...DEFAULT_RULES];
        const matching = getMatchingUrlRules(window.location.href);
        const newFilter = {
          id: 'flt_' + Date.now().toString(36),
          name: 'Picked ' + selector.slice(0, 22),
          enabled: true,
          strategy: 'selector',
          networkUrlFilter: '',
          rowSelector: selector,
          fields: [],
          outputFormat: 'csv',
          delimiter: ',',
          includeBom: true,
          sheetName: '',
          deduplicateRows: true,
          keyColumns: '',
          replaceMissingRows: true,
          settleDelayMs: 700,
        };

        if (matching.length > 0) {
          const targetIdx = rules.findIndex((r) => r.id === matching[0].id);
          if (targetIdx >= 0) {
            rules[targetIdx] = {
              ...rules[targetIdx],
              filters: [...(rules[targetIdx].filters || []), newFilter],
            };
          }
        } else {
          rules.push({
            id: 'url_' + Date.now().toString(36),
            name: window.location.hostname || 'Site',
            urlPattern: window.location.origin + '/*',
            enabled: true,
            filters: [newFilter],
          });
        }

        await ext.storage.local.set({ pagerelayRules: rules, pagerelayRulesCustomized: true });
        urlRules = rules;
        captureDomForMatchingRules(true);
        ext.runtime.sendMessage({
          type: 'PAGERELAY_PICKER_SAVED',
          selector,
          matchCount,
        });
      }
      cleanup();
    }

    function onKey(e) {
      if (e.key === 'Escape') cleanup();
    }

    document.addEventListener('mousemove', onMove, true);
    document.addEventListener('click', onClick, true);
    document.addEventListener('keydown', onKey, true);
  }

  ext.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
    if (msg.type === 'PAGERELAY_START_PICKER') {
      startElementPicker();
      sendResponse({ ok: true });
      return false;
    }
    if (msg.type === 'PAGERELAY_CAPTURE_NOW') {
      const info = captureDomForMatchingRules(true);
      sendResponse({ ok: true, ...info });
      return false;
    }
  });
})();
`;
}

function generateBackgroundJs(config: ExtensionConfig): string {
  const defaultGlobals = {
    maxSessionRows: config.maxSessionRows,
    clearOnBrowserRestart: config.clearOnBrowserRestart,
    zipFilenameTemplate: config.zipFilenameTemplate.trim() || 'pagerelay-{{date}}-{{rows}}-rows.zip',
    minCaptureIntervalMs: config.minCaptureIntervalMs,
    googleSheetsEnabled: Boolean(config.googleSheetsEnabled),
    googleSheetsWebhookUrl: (config.googleSheetsWebhookUrl || '').trim(),
  };

  return `// PageRelay MV3 Background (${config.targetBrowser === 'firefox' ? 'Firefox Event Page' : 'Chrome Service Worker'})
// Zero outbound requests to scraped websites. Optional on-demand POST to Google Sheets when enabled.
const ext = typeof browser !== 'undefined' ? browser : chrome;
const DEFAULT_RULES = ${safeJson(config.urlRules)};
const DEFAULT_RULES_SIG = JSON.stringify(DEFAULT_RULES);
const DEFAULT_GLOBALS = ${safeJson(defaultGlobals)};
const DEFAULT_GLOBALS_SIG = JSON.stringify(DEFAULT_GLOBALS);

const EMPTY_STORE = () => ({
  startedAt: new Date().toISOString(),
  totalRows: 0,
  duplicatesSkipped: 0,
  buckets: {},
});

let writeQueue = Promise.resolve();
function enqueueWrite(task) {
  const next = writeQueue.then(task, task);
  writeQueue = next.catch((err) => {
    console.error('[PageRelay] Storage write failed:', (err && err.message) || err);
  });
  return next;
}

function formatBadgeCount(count) {
  if (!count) return '';
  if (count >= 1000) return (count / 1000).toFixed(count >= 10000 ? 0 : 1) + 'k';
  return String(count);
}

async function refreshBadge(store, paused) {
  const count = store ? Number(store.totalRows) || 0 : 0;
  await ext.action.setBadgeText({ text: formatBadgeCount(count) });
  await ext.action.setBadgeBackgroundColor({
    color: paused ? '#d97706' : count > 0 ? '#1d4ed8' : '#64748b',
  });
}

async function getGlobals() {
  const stored = await ext.storage.local.get(['pagerelayGlobals']);
  return { ...DEFAULT_GLOBALS, ...(stored.pagerelayGlobals || {}) };
}

async function getStore() {
  const stored = await ext.storage.local.get(['pagerelayStore']);
  return stored.pagerelayStore && stored.pagerelayStore.buckets
    ? stored.pagerelayStore
    : EMPTY_STORE();
}

ext.runtime.onInstalled.addListener(async () => {
  const existing = await ext.storage.local.get([
    'pagerelayRules',
    'pagerelayGlobals',
  ]);
  // Preserve user-configured rules across all extension updates; seed defaults only on first install.
  if (!Array.isArray(existing.pagerelayRules)) {
    await ext.storage.local.set({
      pagerelayRules: DEFAULT_RULES,
      pagerelayDefaultSig: DEFAULT_RULES_SIG,
    });
  }
  // Preserve user globals across updates while filling in any newly introduced default keys.
  if (!existing.pagerelayGlobals || typeof existing.pagerelayGlobals !== 'object') {
    await ext.storage.local.set({
      pagerelayGlobals: DEFAULT_GLOBALS,
      pagerelayGlobalsSig: DEFAULT_GLOBALS_SIG,
    });
  } else {
    const mergedGlobals = { ...DEFAULT_GLOBALS, ...existing.pagerelayGlobals };
    await ext.storage.local.set({
      pagerelayGlobals: mergedGlobals,
    });
  }
  ${
    config.contextMenuEnabled
      ? `try {
    await ext.contextMenus.removeAll();
  } catch (_) {}
  ext.contextMenus.create({
    id: 'pagerelay-download-zip',
    title: 'Download Collected Data (.zip)',
    contexts: ['page'],
  });
  ext.contextMenus.create({
    id: 'pagerelay-post-sheet',
    title: 'Post Collected Data to Google Sheet',
    contexts: ['page'],
  });
  ext.contextMenus.create({
    id: 'pagerelay-post-webhooks',
    title: 'Post JSON Snapshot to Webhook API',
    contexts: ['page'],
  });
  ext.contextMenus.create({
    id: 'pagerelay-clear-session',
    title: 'Clear Collected Data (Discard)',
    contexts: ['page'],
  });`
      : '// Context menus disabled'
  }
  const store = await getStore();
  const { pagerelayPaused } = await ext.storage.local.get(['pagerelayPaused']);
  await refreshBadge(store, Boolean(pagerelayPaused));
});

ext.runtime.onStartup.addListener(async () => {
  const globals = await getGlobals();
  if (globals.clearOnBrowserRestart) {
    const fresh = EMPTY_STORE();
    await ext.storage.local.set({ pagerelayStore: fresh });
    await refreshBadge(fresh, false);
  } else {
    const store = await getStore();
    const { pagerelayPaused } = await ext.storage.local.get(['pagerelayPaused']);
    await refreshBadge(store, Boolean(pagerelayPaused));
  }
});

function notify(title, message) {
  try {
    const maybePromise = ext.notifications.create({
      type: 'basic',
      iconUrl: 'icons/icon-128.png',
      title: String(title || 'PageRelay'),
      message: String(message || ''),
    });
    if (maybePromise && typeof maybePromise.catch === 'function') {
      maybePromise.catch(() => {});
    }
  } catch (_) {}
}

function stripNumberSeparators(raw) {
  if (raw === null || raw === undefined) return '';
  const str = String(raw).trim();
  if (!str) return '';
  if (/^-?\\d{1,3}(?:[.,]\\d{3})+$/.test(str)) {
    return str.replace(/[.,]/g, '');
  }
  if (/^-?\\d{1,3}(?:[\\s\\u00A0\\u202F]\\d{3})+$/.test(str)) {
    return str.replace(/[\\s\\u00A0\\u202F]/g, '');
  }
  return str;
}

function normalizeRowValues(row) {
  const out = {};
  for (const [key, val] of Object.entries(row || {})) {
    out[key] = stripNumberSeparators(val);
  }
  return out;
}

function getRowGroupKey(row, groupCols) {
  if (!Array.isArray(groupCols) || groupCols.length === 0) return '';
  const lowerMap = new Map();
  for (const [k, v] of Object.entries(row || {})) {
    lowerMap.set(k.trim().toLowerCase(), String(v == null ? '' : v).trim().toLowerCase());
  }
  return groupCols.map((c) => lowerMap.get(String(c).trim().toLowerCase()) || '').join('\\u0000');
}

function prepareFilterRecords(fltBucket) {
  const rawEntries = Array.isArray(fltBucket && fltBucket.entries) ? fltBucket.entries : [];
  const normalizedRows = rawEntries.map((entry) => normalizeRowValues(entry && entry.row));

  const colSet = new Set();
  for (const row of normalizedRows) {
    for (const k of Object.keys(row)) colSet.add(k);
  }
  const cols = Array.from(colSet);

  const numericCols = new Set();
  for (const col of cols) {
    let sawValue = false;
    let allNumeric = true;
    for (const row of normalizedRows) {
      const val = String(row[col] == null ? '' : row[col]).trim();
      if (!val) continue;
      sawValue = true;
      if (!/^-?\\d+(?:\\.\\d+)?$/.test(val)) {
        allNumeric = false;
        break;
      }
    }
    if (sawValue && allNumeric) numericCols.add(col);
  }

  let output = normalizedRows;
  if (fltBucket && fltBucket.deduplicateRows !== false && normalizedRows.length > 1) {
    const requestedKeys = String(fltBucket.keyColumns || '')
      .split(',')
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean);

    let keyCols = [];
    if (requestedKeys.length > 0) {
      keyCols = cols.filter((c) => requestedKeys.includes(c.trim().toLowerCase()));
    } else {
      const nonNumericCols = cols.filter((c) => !numericCols.has(c));
      keyCols = nonNumericCols.length > 0 && numericCols.size > 0 ? nonNumericCols : cols;
    }

    const byKey = new Map();
    for (const row of normalizedRows) {
      const key = keyCols
        .map((c) => String(row[c] == null ? '' : row[c]).trim().toLowerCase())
        .join('\\u0000');
      byKey.set(key, row); // Most recent row overwrites older duplicate
    }
    output = Array.from(byKey.values());
  }

  if (numericCols.size > 0) {
    output = output.map((row) => {
      const filled = { ...row };
      for (const col of numericCols) {
        if (!filled[col] || !String(filled[col]).trim()) {
          filled[col] = '0';
        }
      }
      return filled;
    });
  }

  return { cols, records: output, numericCols };
}

function recomputeTotalRows(store) {
  let total = 0;
  for (const ub of Object.values(store.buckets || {})) {
    for (const fb of Object.values(ub.filters || {})) {
      total += Array.isArray(fb.entries) ? fb.entries.length : 0;
    }
  }
  store.totalRows = total;
  return total;
}

async function appendBatch(batch) {
  return enqueueWrite(async () => {
    const [globals, stored] = await Promise.all([
      getGlobals(),
      ext.storage.local.get(['pagerelayStore', 'pagerelayPaused']),
    ]);
    if (stored.pagerelayPaused || !batch) return { skipped: true };

    const store =
      stored.pagerelayStore && stored.pagerelayStore.buckets
        ? stored.pagerelayStore
        : EMPTY_STORE();

    const maxRows = Math.max(100, Number(globals.maxSessionRows) || 25000);

    const urlRuleId = batch.urlRuleId || 'default-url';
    if (!store.buckets[urlRuleId]) {
      store.buckets[urlRuleId] = {
        urlRuleId,
        name: batch.urlRuleName || urlRuleId,
        filters: {},
      };
    }
    const urlBucket = store.buckets[urlRuleId];
    urlBucket.name = batch.urlRuleName || urlBucket.name;

    const filterId = batch.filterId || 'default-filter';
    if (!urlBucket.filters[filterId]) {
      urlBucket.filters[filterId] = {
        filterId,
        name: batch.filterName || filterId,
        sheetName: batch.sheetName || '',
        outputFormat: batch.outputFormat || 'csv',
        delimiter: batch.delimiter || ',',
        includeBom: Boolean(batch.includeBom),
        deduplicateRows: batch.deduplicateRows !== false,
        keyColumns: batch.keyColumns || '',
        replaceMissingRows: batch.replaceMissingRows !== false,
        entries: [],
        duplicatesSkipped: 0,
        lastSeenAt: '',
      };
    }
    const fltBucket = urlBucket.filters[filterId];
    fltBucket.name = batch.filterName || fltBucket.name;
    fltBucket.sheetName = typeof batch.sheetName === 'string' ? batch.sheetName : fltBucket.sheetName || '';
    fltBucket.outputFormat = batch.outputFormat || fltBucket.outputFormat;
    fltBucket.delimiter = batch.delimiter || fltBucket.delimiter;
    fltBucket.includeBom = Boolean(batch.includeBom);
    fltBucket.deduplicateRows = batch.deduplicateRows !== false;
    fltBucket.keyColumns = typeof batch.keyColumns === 'string' ? batch.keyColumns : fltBucket.keyColumns || '';
    fltBucket.replaceMissingRows = batch.replaceMissingRows !== false;

    const incomingRows = (batch.rows || []).map((row) => normalizeRowValues(row));
    const beforeCount = fltBucket.entries.length;
    const replaceMissing = fltBucket.replaceMissingRows !== false;
    const pageCols = Array.isArray(batch.pageColumns) ? batch.pageColumns.filter(Boolean) : [];

    // Replace existing snapshot for the same store/group so disappeared items are deleted
    if (replaceMissing && incomingRows.length > 0) {
      if (pageCols.length > 0) {
        const incomingGroups = new Set();
        for (const row of incomingRows) {
          const gk = getRowGroupKey(row, pageCols);
          if (gk.replace(/\\u0000/g, '').trim()) {
            incomingGroups.add(gk);
          }
        }
        if (incomingGroups.size > 0) {
          fltBucket.entries = fltBucket.entries.filter((existing) => {
            const gk = getRowGroupKey(existing.row, pageCols);
            return !incomingGroups.has(gk);
          });
        }
      } else {
        fltBucket.entries = [];
      }
    }

    for (const row of incomingRows) {
      fltBucket.entries.push({
        strategyUsed: batch.strategyUsed || 'auto',
        row,
      });
    }

    // Deduplicate immediately keeping the most recent value per key
    if (fltBucket.deduplicateRows !== false && fltBucket.entries.length > 1) {
      const prepared = prepareFilterRecords(fltBucket);
      const removed = fltBucket.entries.length - prepared.records.length;
      if (removed > 0) {
        fltBucket.duplicatesSkipped += removed;
        store.duplicatesSkipped += removed;
      }
      fltBucket.entries = prepared.records.map((row) => ({
        strategyUsed: batch.strategyUsed || 'auto',
        row,
      }));
    }

    recomputeTotalRows(store);
    if (store.totalRows > maxRows) {
      const overflow = store.totalRows - maxRows;
      fltBucket.entries = fltBucket.entries.slice(0, Math.max(0, fltBucket.entries.length - overflow));
      recomputeTotalRows(store);
    }

    const added = Math.max(0, fltBucket.entries.length - beforeCount);
    if (incomingRows.length > 0) {
      fltBucket.lastSeenAt = new Date().toISOString();
    }

    await ext.storage.local.set({ pagerelayStore: store });
    await refreshBadge(store, false);
    return { added, total: store.totalRows };
  });
}

async function clearSession() {
  return enqueueWrite(async () => {
    const fresh = EMPTY_STORE();
    await ext.storage.local.set({ pagerelayStore: fresh });
    const { pagerelayPaused } = await ext.storage.local.get(['pagerelayPaused']);
    await refreshBadge(fresh, Boolean(pagerelayPaused));
    notify('Session cleared', 'All accumulated URL and filter data has been discarded.');
    return { ok: true, total: 0 };
  });
}

function slugify(raw, fallback) {
  return (
    String(raw || '')
      .toLowerCase()
      .replace(/^https?:\\/\\//, '')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 60) || fallback
  );
}

function uniqueSlug(base, used) {
  let candidate = base;
  let n = 2;
  while (used.has(candidate)) {
    candidate = base + '-' + n;
    n += 1;
  }
  used.add(candidate);
  return candidate;
}

function escapeCsvCell(value, delimiter) {
  const str = String(value == null ? '' : value);
  if (
    str.includes(delimiter) ||
    str.includes('"') ||
    str.includes('\\n') ||
    str.includes('\\r')
  ) {
    return '"' + str.replace(/"/g, '""') + '"';
  }
  return str;
}

function formatFilterBucket(fltBucket) {
  const { cols, records } = prepareFilterRecords(fltBucket);

  if (fltBucket.outputFormat === 'json') {
    return { ext: 'json', content: JSON.stringify(records, null, 2), rowCount: records.length };
  }
  if (fltBucket.outputFormat === 'jsonl') {
    return {
      ext: 'jsonl',
      content: records.map((r) => JSON.stringify(r)).join('\\n'),
      rowCount: records.length,
    };
  }

  const delimiter = fltBucket.outputFormat === 'tsv' ? '\\t' : fltBucket.delimiter || ',';
  const header = cols.map((c) => escapeCsvCell(c, delimiter)).join(delimiter);
  const lines = records.map((r) => cols.map((c) => escapeCsvCell(r[c], delimiter)).join(delimiter));
  const body = [header, ...lines].join('\\r\\n');
  const includeBom = fltBucket.outputFormat === 'csv' && Boolean(fltBucket.includeBom);
  return {
    ext: fltBucket.outputFormat === 'tsv' ? 'tsv' : 'csv',
    content: includeBom ? '\\uFEFF' + body : body,
    rowCount: records.length,
  };
}

// Pure-JS CRC-32 + PKZIP (STORE method) builder — zero external dependencies
const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(bytes) {
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) {
    c = CRC_TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function buildZipBytes(files) {
  const encoder = new TextEncoder();
  const localParts = [];
  const centralParts = [];
  let offset = 0;

  for (const file of files) {
    const nameBytes = encoder.encode(file.name);
    const dataBytes = encoder.encode(file.content);
    const checksum = crc32(dataBytes);

    const localHeader = new Uint8Array(30 + nameBytes.length);
    const lv = new DataView(localHeader.buffer);
    lv.setUint32(0, 0x04034b50, true);
    lv.setUint16(4, 20, true);
    lv.setUint16(6, 0x0800, true);
    lv.setUint16(8, 0, true);
    lv.setUint16(10, 0, true);
    lv.setUint16(12, 0x5421, true);
    lv.setUint32(14, checksum, true);
    lv.setUint32(18, dataBytes.length, true);
    lv.setUint32(22, dataBytes.length, true);
    lv.setUint16(26, nameBytes.length, true);
    lv.setUint16(28, 0, true);
    localHeader.set(nameBytes, 30);

    localParts.push(localHeader, dataBytes);

    const cdHeader = new Uint8Array(46 + nameBytes.length);
    const cv = new DataView(cdHeader.buffer);
    cv.setUint32(0, 0x02014b50, true);
    cv.setUint16(4, 20, true);
    cv.setUint16(6, 20, true);
    cv.setUint16(8, 0x0800, true);
    cv.setUint16(10, 0, true);
    cv.setUint16(12, 0, true);
    cv.setUint16(14, 0x5421, true);
    cv.setUint32(16, checksum, true);
    cv.setUint32(20, dataBytes.length, true);
    cv.setUint32(24, dataBytes.length, true);
    cv.setUint16(28, nameBytes.length, true);
    cv.setUint16(30, 0, true);
    cv.setUint16(32, 0, true);
    cv.setUint16(34, 0, true);
    cv.setUint16(36, 0, true);
    cv.setUint32(38, 0, true);
    cv.setUint32(42, offset, true);
    cdHeader.set(nameBytes, 46);

    centralParts.push(cdHeader);
    offset += localHeader.length + dataBytes.length;
  }

  const cdSize = centralParts.reduce((sum, part) => sum + part.length, 0);
  const eocd = new Uint8Array(22);
  const ev = new DataView(eocd.buffer);
  ev.setUint32(0, 0x06054b50, true);
  ev.setUint16(4, 0, true);
  ev.setUint16(6, 0, true);
  ev.setUint16(8, files.length, true);
  ev.setUint16(10, files.length, true);
  ev.setUint32(12, cdSize, true);
  ev.setUint32(16, offset, true);
  ev.setUint16(20, 0, true);

  const output = new Uint8Array(offset + cdSize + eocd.length);
  let cursor = 0;
  for (const part of localParts) {
    output.set(part, cursor);
    cursor += part.length;
  }
  for (const part of centralParts) {
    output.set(part, cursor);
    cursor += part.length;
  }
  output.set(eocd, cursor);
  return output;
}

function bytesToBase64(bytes) {
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode.apply(null, bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

async function downloadSessionZip() {
  const [store, globals] = await Promise.all([getStore(), getGlobals()]);
  if (!store.totalRows || store.totalRows === 0) {
    notify('Nothing to download yet', 'Browse a configured URL to collect data first.');
    return { ok: false, error: 'No data collected yet.' };
  }

  const files = [];
  const usedUrlFolders = new Set();
  const summaryUrls = [];
  let exportedTotalRows = 0;

  for (const urlBucket of Object.values(store.buckets)) {
    const folder = uniqueSlug(slugify(urlBucket.name || urlBucket.urlRuleId, 'url'), usedUrlFolders);
    const usedFilterNames = new Set();
    const summaryFilters = [];

    for (const fltBucket of Object.values(urlBucket.filters || {})) {
      if (!fltBucket.entries || fltBucket.entries.length === 0) continue;
      const formatted = formatFilterBucket(fltBucket);
      const baseName = uniqueSlug(slugify(fltBucket.name || fltBucket.filterId, 'filter'), usedFilterNames);
      const filePath = folder + '/' + baseName + '.' + formatted.ext;
      exportedTotalRows += formatted.rowCount;

      files.push({ name: filePath, content: formatted.content });
      summaryFilters.push({
        filterId: fltBucket.filterId,
        name: fltBucket.name,
        format: fltBucket.outputFormat,
        rows: formatted.rowCount,
        duplicatesSkipped: fltBucket.duplicatesSkipped,
        file: filePath,
      });
    }

    if (summaryFilters.length > 0) {
      summaryUrls.push({
        urlRuleId: urlBucket.urlRuleId,
        name: urlBucket.name,
        folder,
        filters: summaryFilters,
      });
    }
  }

  files.push({
    name: 'summary.json',
    content: JSON.stringify(
      {
        startedAt: store.startedAt,
        exportedAt: new Date().toISOString(),
        totalRows: exportedTotalRows,
        duplicatesSkipped: store.duplicatesSkipped,
        urls: summaryUrls,
      },
      null,
      2
    ),
  });

  const zipBytes = buildZipBytes(files);
  const date = new Date().toISOString().slice(0, 10);
  let filename = String(globals.zipFilenameTemplate || 'pagerelay-{{date}}-{{rows}}-rows.zip')
    .replace(/\\{\\{date\\}\\}/g, date)
    .replace(/\\{\\{rows\\}\\}/g, String(exportedTotalRows))
    .replace(/[\\\\/:*?"<>|\\x00-\\x1f]+/g, '-')
    .replace(/\\.\\./g, '-')
    .replace(/^[.\\s-]+/, '');
  if (!filename) filename = 'pagerelay-' + date + '.zip';
  if (!filename.toLowerCase().endsWith('.zip')) filename += '.zip';

  try {
    // Firefox blocks data: URLs in downloads.download() — use Blob URL in Firefox event pages,
    // and base64 data: URL inside Chrome MV3 service workers (where URL.createObjectURL is unavailable).
    if (typeof browser !== 'undefined' && typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function') {
      const blobUrl = URL.createObjectURL(new Blob([zipBytes], { type: 'application/zip' }));
      await ext.downloads.download({ url: blobUrl, filename, saveAs: false });
      setTimeout(() => URL.revokeObjectURL(blobUrl), 15000);
    } else {
      const dataUrl = 'data:application/zip;base64,' + bytesToBase64(zipBytes);
      await ext.downloads.download({ url: dataUrl, filename, saveAs: false });
    }

    notify('ZIP downloaded', exportedTotalRows + ' rows grouped across ' + summaryUrls.length + ' URL(s).');
    return {
      ok: true,
      filename,
      rows: exportedTotalRows,
      fileCount: files.length,
      sizeKb: Math.max(1, Math.round(zipBytes.length / 1024)),
    };
  } catch (err) {
    const msg = 'ZIP download failed: ' + ((err && err.message) || String(err));
    console.error('[PageRelay]', msg);
    notify('ZIP download failed', msg);
    return { ok: false, error: msg };
  }
}

function sanitizeSheetName(raw, fallback) {
  const cleaned = String(raw || '')
    .replace(/[\\[\\]\\*\\/\\\\\\?\\:]/g, ' ')
    .replace(/\\s+/g, ' ')
    .trim()
    .slice(0, 100);
  return cleaned || fallback || 'Sheet1';
}

function uniqueSheetName(base, used) {
  let candidate = base.slice(0, 100);
  let n = 2;
  while (used.has(candidate.toLowerCase())) {
    const suffix = ' (' + n + ')';
    candidate = base.slice(0, Math.max(1, 100 - suffix.length)) + suffix;
    n += 1;
  }
  used.add(candidate.toLowerCase());
  return candidate;
}

async function postToGoogleSheet() {
  const [store, globals] = await Promise.all([getStore(), getGlobals()]);
  if (!globals.googleSheetsEnabled) {
    const msg = 'Google Sheets posting is disabled. Enable it in Rules (Settings) first.';
    notify('Google Sheet update failed', msg);
    return { ok: false, error: msg };
  }
  const webhookUrl = String(globals.googleSheetsWebhookUrl || '').trim();
  if (!/^https:\\/\\//i.test(webhookUrl)) {
    const msg = 'Set a valid https:// Google Sheets Web App URL in Rules (Settings).';
    notify('Google Sheet update failed', msg);
    return { ok: false, error: msg };
  }
  if (/docs\\.google\\.com\\/spreadsheets/i.test(webhookUrl)) {
    const msg =
      'That looks like the spreadsheet link, not the Apps Script Web App URL. Deploy apps-script/Code.gs and paste the https://script.google.com/macros/s/.../exec URL.';
    notify('Google Sheet update failed', msg);
    return { ok: false, error: msg };
  }

  const sheets = [];
  const usedSheetNames = new Set();

  for (const urlBucket of Object.values(store.buckets)) {
    for (const fltBucket of Object.values(urlBucket.filters || {})) {
      if (!fltBucket.entries || fltBucket.entries.length === 0) continue;
      const { cols: columns, records } = prepareFilterRecords(fltBucket);
      if (columns.length === 0 || records.length === 0) continue;

      const rows = records.map((record) =>
        columns.map((c) => {
          const val = record[c];
          return val == null ? '' : String(val);
        })
      );

      const sheetName = uniqueSheetName(
        sanitizeSheetName(fltBucket.sheetName || fltBucket.name || fltBucket.filterId, 'Data'),
        usedSheetNames
      );

      sheets.push({ sheetName, columns, rows });
    }
  }

  if (sheets.length === 0) {
    notify('Nothing to post yet', 'Collect data from a configured URL first.');
    return { ok: false, error: 'No collected rows to post yet.' };
  }

  try {
    // text/plain avoids CORS preflight OPTIONS requests on Google Apps Script Web Apps.
    // credentials: 'omit' prevents multi-account Google cookie redirects when access is "Anyone".
    const res = await fetch(webhookUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      redirect: 'follow',
      credentials: 'omit',
      body: JSON.stringify({ mode: 'overwrite', sheets }),
    });
    const finalUrl = String(res.url || '');
    const text = await res.text();
    const trimmed = String(text || '').trim();

    if (
      finalUrl.includes('accounts.google.com') ||
      (trimmed.startsWith('<') && /ServiceLogin|Sign in|accounts\\.google\\.com/i.test(trimmed))
    ) {
      const msg =
        'Apps Script redirected to Google Sign-In. In Apps Script, open Deploy → Manage deployments → Edit, set "Who has access" to "Anyone", deploy a new version, and paste the /exec URL.';
      notify('Google Sheet update failed', msg);
      return { ok: false, error: msg };
    }

    let parsed = null;
    try {
      parsed = JSON.parse(trimmed);
    } catch (_) {}

    if (!res.ok) {
      const msg = 'Google Sheet returned HTTP ' + res.status + (trimmed ? ': ' + trimmed.slice(0, 140) : '');
      notify('Google Sheet update failed', msg);
      return { ok: false, error: msg };
    }

    if (!parsed || parsed.ok !== true) {
      const snippet = trimmed
        .replace(/<[^>]+>/g, ' ')
        .replace(/\\s+/g, ' ')
        .trim()
        .slice(0, 160);
      const msg =
        (parsed && parsed.error) ||
        'Apps Script did not return confirmation JSON. Check that apps-script/Code.gs is saved and redeployed as a new Web app version with "Who has access: Anyone".' +
          (snippet ? ' Response: ' + snippet : '');
      notify('Google Sheet update failed', msg);
      return { ok: false, error: msg };
    }

    const totalRows = sheets.reduce((sum, s) => sum + s.rows.length, 0);
    const updated = Array.isArray(parsed.updated)
      ? parsed.updated
      : sheets.map((s) => ({ sheetName: s.sheetName, rows: s.rows.length }));

    notify(
      'Google Sheet updated',
      'Overwrote ' + updated.length + ' sheet tab(s) with ' + totalRows + ' row(s).'
    );
    return { ok: true, sheetCount: updated.length, totalRows, updated };
  } catch (err) {
    const rawMsg = (err && err.message) || '';
    const isNetwork = /failed to fetch|networkerror|load failed/i.test(rawMsg);
    const msg = isNetwork
      ? 'Could not reach the Google Sheets Web App (' +
        rawMsg +
        '). Check your internet connection, verify the /exec URL, and ensure the extension has permission for script.google.com.'
      : 'POST failed: ' + (rawMsg || 'Check the Web App URL and make sure it allows Anyone.');
    console.error('[PageRelay]', msg);
    notify('Google Sheet update failed', msg);
    return { ok: false, error: msg };
  }
}

function parseFieldMap(raw) {
  const entries = String(raw || '')
    .split(/[\\n,]+/)
    .map((part) => part.trim())
    .filter(Boolean);
  const result = [];
  for (const entry of entries) {
    const sepIdx = entry.indexOf('=') >= 0 ? entry.indexOf('=') : entry.indexOf(':');
    if (sepIdx >= 0) {
      const targetKey = entry.slice(0, sepIdx).trim();
      const sourceColumn = entry.slice(sepIdx + 1).trim();
      if (targetKey && sourceColumn) result.push({ targetKey, sourceColumn });
    } else {
      result.push({ targetKey: entry, sourceColumn: entry });
    }
  }
  return result;
}

function coerceWebhookValue(raw, coerceNumbers) {
  const cleaned = stripNumberSeparators(raw);
  if (coerceNumbers === false || cleaned === '') return cleaned;
  if (/^-?\\d+(?:\\.\\d+)?$/.test(cleaned)) {
    const num = Number(cleaned);
    if (Number.isFinite(num) && (cleaned.indexOf('.') >= 0 || Number.isSafeInteger(num))) {
      return num;
    }
  }
  return cleaned;
}

function aggregateWebhookItems(items, itemKeyFields) {
  if (!Array.isArray(items) || items.length <= 1) return items;

  const keySet = new Set();
  for (const item of items) {
    for (const k of Object.keys(item)) keySet.add(k);
  }
  const allKeys = Array.from(keySet);

  const numericKeys = new Set();
  for (const key of allKeys) {
    let sawValue = false;
    let allNumeric = true;
    for (const item of items) {
      const val = item[key];
      if (val === '' || val === undefined || val === null) continue;
      sawValue = true;
      if (typeof val === 'number' && Number.isFinite(val)) continue;
      if (typeof val === 'string' && /^-?\\d+(?:\\.\\d+)?$/.test(val.trim())) continue;
      allNumeric = false;
      break;
    }
    if (sawValue && allNumeric) numericKeys.add(key);
  }

  const requestedKeys = String(itemKeyFields || '')
    .split(',')
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);

  const keyFields =
    requestedKeys.length > 0
      ? allKeys.filter((k) => requestedKeys.includes(k.trim().toLowerCase()))
      : allKeys.filter((k) => !numericKeys.has(k));

  if (keyFields.length === 0) return items;

  const sumKeys = allKeys.filter((k) => numericKeys.has(k) && !keyFields.includes(k));
  if (sumKeys.length === 0) {
    const deduped = new Map();
    for (const item of items) {
      const sig = keyFields
        .map((k) => String(item[k] == null ? '' : item[k]).trim().toLowerCase())
        .join('\\u0000');
      deduped.set(sig, { ...item });
    }
    return Array.from(deduped.values());
  }

  const toNum = (v) => {
    if (typeof v === 'number' && Number.isFinite(v)) return v;
    const n = Number(String(v == null ? '' : v).trim());
    return Number.isFinite(n) ? n : 0;
  };

  const merged = new Map();
  for (const item of items) {
    const sig = keyFields
      .map((k) => String(item[k] == null ? '' : item[k]).trim().toLowerCase())
      .join('\\u0000');
    const existing = merged.get(sig);
    if (!existing) {
      const copy = { ...item };
      for (const sk of sumKeys) copy[sk] = toNum(item[sk]);
      merged.set(sig, copy);
      continue;
    }
    for (const sk of sumKeys) {
      const a = toNum(existing[sk]);
      const b = toNum(item[sk]);
      existing[sk] = Number.isInteger(a) && Number.isInteger(b)
        ? a + b
        : Number((a + b).toFixed(10));
    }
    for (const k of allKeys) {
      if (sumKeys.includes(k)) continue;
      if ((existing[k] === '' || existing[k] === undefined) && item[k] !== '' && item[k] !== undefined) {
        existing[k] = item[k];
      }
    }
  }

  return Array.from(merged.values());
}

function buildWebhookPayload(records, webhook) {
  const coerce = webhook.coerceNumbers !== false;
  const shouldAggregate = Boolean(webhook.aggregateItems);
  const timestampKey = String(webhook.timestampKey || '').trim();
  const capturedAt = new Date().toISOString().replace(/\\.\\d{3}Z$/, 'Z');
  const mode = webhook.payloadMode === 'grouped' ? 'grouped' : 'rows';

  const colSet = new Set();
  for (const row of records) {
    for (const key of Object.keys(row || {})) colSet.add(key);
  }
  const allCols = Array.from(colSet);

  if (mode === 'rows') {
    const itemMap = parseFieldMap(webhook.itemFieldMap);
    const rawMapped = records.map((row) => {
      const out = {};
      if (itemMap.length > 0) {
        for (const pair of itemMap) {
          out[pair.targetKey] = coerceWebhookValue(row[pair.sourceColumn], coerce);
        }
      } else {
        for (const col of allCols) {
          out[col] = coerceWebhookValue(row[col], coerce);
        }
      }
      return out;
    });
    const mapped = shouldAggregate
      ? aggregateWebhookItems(rawMapped, webhook.itemKeyFields)
      : rawMapped;
    const arrayKey = String(webhook.groupsKey || '').trim();
    if (arrayKey || timestampKey) {
      const wrapper = {};
      if (timestampKey) wrapper[timestampKey] = capturedAt;
      wrapper[arrayKey || 'rows'] = mapped;
      return wrapper;
    }
    return mapped;
  }

  const groupMap = parseFieldMap(webhook.groupFieldMap);
  const groupColsUsed = new Set(groupMap.map((m) => m.sourceColumn.trim().toLowerCase()));
  const groupByCol = String(webhook.groupByColumn || '').trim() || (groupMap[0] ? groupMap[0].sourceColumn : '');

  const explicitItemMap = parseFieldMap(webhook.itemFieldMap);
  const itemMap =
    explicitItemMap.length > 0
      ? explicitItemMap
      : allCols
          .filter((col) => {
            const lower = col.trim().toLowerCase();
            return lower !== groupByCol.trim().toLowerCase() && !groupColsUsed.has(lower);
          })
          .map((col) => ({ targetKey: col, sourceColumn: col }));

  const itemsKey = String(webhook.itemsKey || 'items').trim() || 'items';
  const groupsKey = String(webhook.groupsKey || 'groups').trim() || 'groups';
  const groups = new Map();

  for (const row of records) {
    const rawKey = groupByCol ? String(row[groupByCol] == null ? '' : row[groupByCol]).trim() : '__default__';
    const mapKey = rawKey.toLowerCase();
    let group = groups.get(mapKey);
    if (!group) {
      group = { fields: {}, items: [] };
      groups.set(mapKey, group);
    }
    for (const pair of groupMap) {
      const val = coerceWebhookValue(row[pair.sourceColumn], coerce);
      if (val !== '' || !(pair.targetKey in group.fields)) {
        group.fields[pair.targetKey] = val;
      }
    }
    if (groupMap.length === 0 && groupByCol) {
      const val = coerceWebhookValue(row[groupByCol], coerce);
      if (val !== '' || !('name' in group.fields)) {
        group.fields.name = val;
      }
    }
    if (itemMap.length > 0) {
      const itemObj = {};
      let hasAnyValue = false;
      for (const pair of itemMap) {
        const val = coerceWebhookValue(row[pair.sourceColumn], coerce);
        if (val !== '') hasAnyValue = true;
        itemObj[pair.targetKey] = val;
      }
      if (hasAnyValue) group.items.push(itemObj);
    }
  }

  const groupList = Array.from(groups.values()).map((g) => ({
    ...g.fields,
    [itemsKey]: shouldAggregate
      ? aggregateWebhookItems(g.items, webhook.itemKeyFields)
      : g.items,
  }));

  const payload = {};
  if (timestampKey) payload[timestampKey] = capturedAt;
  payload[groupsKey] = groupList;
  return payload;
}

function isValidHttpHeaderName(name) {
  return /^[!#$%&'*+\\-.^_\\x60|~0-9A-Za-z]+$/.test(String(name || ''));
}

function parseCustomHeaders(raw) {
  const headers = {};
  const lines = String(raw || '').split(/\\r?\\n/);
  for (let i = 0; i < lines.length; i += 1) {
    const trimmed = lines[i].trim();
    if (!trimmed) continue;
    const idx = trimmed.indexOf(':');
    if (idx <= 0) {
      return {
        headers,
        error: 'Invalid extra header on line ' + (i + 1) + ' ("' + trimmed.slice(0, 60) + '"). Use "Header-Name: value".',
      };
    }
    const name = trimmed.slice(0, idx).trim();
    const val = trimmed.slice(idx + 1).trim();
    if (!isValidHttpHeaderName(name)) {
      return {
        headers,
        error: 'Invalid header name "' + name.slice(0, 40) + '" on line ' + (i + 1) + '.',
      };
    }
    if (!val) {
      return {
        headers,
        error: 'Empty value for header "' + name + '" on line ' + (i + 1) + '.',
      };
    }
    headers[name] = val;
  }
  return { headers, error: null };
}

function formatWebhookHttpError(status, text) {
  let detail = '';
  if (text) {
    try {
      const parsed = JSON.parse(text);
      const rawDetail =
        (parsed && (parsed.error || parsed.message || parsed.detail)) || '';
      if (typeof rawDetail === 'string') {
        detail = rawDetail.trim();
      } else if (rawDetail) {
        detail = JSON.stringify(rawDetail);
      }
    } catch (_) {
      detail = text.replace(/<[^>]+>/g, ' ').replace(/\\s+/g, ' ').trim();
    }
  }
  detail = String(detail || '').slice(0, 220);

  let hint = '';
  if (status === 401 || status === 403) {
    hint = ' (check your API token and auth header)';
  } else if (status === 404) {
    hint = ' (endpoint not found — verify the URL path)';
  } else if (status === 405) {
    hint = ' (HTTP method not allowed — try POST or PUT)';
  } else if (status === 400 || status === 422) {
    hint = ' (server rejected payload — check field names and types)';
  } else if (status === 429) {
    hint = ' (rate limited — wait a moment and try again)';
  } else if (status >= 500) {
    hint = ' (server error on the API host)';
  }

  return 'HTTP ' + status + (detail ? ' — ' + detail : '') + hint;
}

async function getRulesList() {
  const stored = await ext.storage.local.get(['pagerelayRules']);
  return Array.isArray(stored.pagerelayRules) ? stored.pagerelayRules : DEFAULT_RULES;
}

function findFilterWebhookEntries(rules) {
  const entries = [];
  for (const rule of rules || []) {
    for (const flt of rule.filters || []) {
      if (flt && flt.webhook && flt.webhook.enabled) {
        entries.push({
          urlRuleId: rule.id,
          urlRuleName: rule.name || rule.id,
          filterId: flt.id,
          filterName: flt.name || flt.id,
          webhook: flt.webhook,
        });
      }
    }
  }
  return entries;
}

async function postToWebhooks() {
  const [store, rules] = await Promise.all([getStore(), getRulesList()]);
  const targets = findFilterWebhookEntries(rules);
  if (targets.length === 0) {
    const msg = 'No filters have Webhook API POST enabled. Enable it in Rules (Options).';
    notify('Webhook POST failed', msg);
    return { ok: false, error: msg, results: [], errors: [msg] };
  }

  const results = [];
  const errors = [];

  for (const target of targets) {
    const label = target.urlRuleName + ' / ' + target.filterName;
    const wh = target.webhook || {};
    const url = String(wh.url || '').trim();
    if (!url) {
      errors.push(label + ': Endpoint URL is empty. Set it in Rules (Options).');
      continue;
    }
    let parsedUrl = null;
    try {
      parsedUrl = new URL(url);
    } catch (_) {
      errors.push(label + ': Invalid endpoint URL ("' + url.slice(0, 80) + '").');
      continue;
    }
    if (parsedUrl.protocol !== 'https:') {
      errors.push(label + ': Endpoint URL must start with https://.');
      continue;
    }

    const urlBucket = store.buckets[target.urlRuleId];
    const fltBucket = urlBucket && urlBucket.filters ? urlBucket.filters[target.filterId] : null;
    if (!fltBucket || !fltBucket.entries || fltBucket.entries.length === 0) {
      continue;
    }

    const { records, cols } = prepareFilterRecords(fltBucket);
    if (records.length === 0) continue;

    const authType = wh.authType || 'bearer';
    const rawToken = String(wh.authToken || '').trim();
    const token =
      authType === 'bearer' ? rawToken.replace(/^Bearer\\s+/i, '').trim() : rawToken;
    if (authType !== 'none' && !token) {
      errors.push(label + ': Missing API token. Set it in Rules (Options).');
      continue;
    }

    const parsedHeaders = parseCustomHeaders(wh.customHeaders);
    if (parsedHeaders.error) {
      errors.push(label + ': ' + parsedHeaders.error);
      continue;
    }

    const headers = {
      ...parsedHeaders.headers,
      'Content-Type': 'application/json',
    };
    if (authType === 'bearer') {
      headers.Authorization = 'Bearer ' + token;
    } else if (authType === 'header') {
      const headerName = String(wh.authHeaderName || 'X-API-Key').trim() || 'X-API-Key';
      if (!isValidHttpHeaderName(headerName)) {
        errors.push(label + ': Invalid auth header name "' + headerName.slice(0, 40) + '".');
        continue;
      }
      headers[headerName] = token;
    }

    if (wh.payloadMode === 'grouped') {
      const groupByCol = String(wh.groupByColumn || '').trim();
      const lowerCols = cols.map((c) => c.trim().toLowerCase());
      if (groupByCol && !lowerCols.includes(groupByCol.toLowerCase())) {
        errors.push(
          label +
            ': Group-by column "' +
            groupByCol +
            '" was not found in extracted columns (' +
            (cols.join(', ') || 'none') +
            ').'
        );
        continue;
      }
    }

    let bodyJson = '';
    let payload = null;
    try {
      payload = buildWebhookPayload(records, wh);
      if (
        wh.payloadMode === 'grouped' &&
        payload &&
        typeof payload === 'object' &&
        !Array.isArray(payload)
      ) {
        const gKey = String(wh.groupsKey || 'groups').trim() || 'groups';
        if (Array.isArray(payload[gKey]) && payload[gKey].length === 0) {
          errors.push(label + ': Grouped payload produced 0 groups. Check Group-by column and field mappings.');
          continue;
        }
      }
      bodyJson = JSON.stringify(payload);
    } catch (err) {
      errors.push(label + ': Failed to build JSON payload — ' + ((err && err.message) || String(err)));
      continue;
    }

    const method = wh.method === 'PUT' ? 'PUT' : 'POST';
    const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const timeoutId = controller ? setTimeout(() => controller.abort(), 20000) : null;

    try {
      const res = await fetch(url, {
        method,
        headers,
        credentials: 'omit',
        body: bodyJson,
        signal: controller ? controller.signal : undefined,
      });
      if (timeoutId) clearTimeout(timeoutId);

      const contentType = String(res.headers.get('content-type') || '').toLowerCase();
      const text = String((await res.text()) || '').trim();
      if (!res.ok) {
        errors.push(label + ': ' + formatWebhookHttpError(res.status, text));
        continue;
      }
      if (
        res.status !== 204 &&
        text &&
        (contentType.includes('text/html') || /^<!doctype html|^<html/i.test(text))
      ) {
        errors.push(
          label +
            ': Server returned HTML instead of a JSON API response (HTTP ' +
            res.status +
            '). Check the endpoint URL or authentication redirect.'
        );
        continue;
      }
      results.push({
        filterName: target.filterName,
        urlRuleName: target.urlRuleName,
        rows: records.length,
        status: res.status,
      });
    } catch (err) {
      if (timeoutId) clearTimeout(timeoutId);
      const isTimeout = err && err.name === 'AbortError';
      const rawMsg = (err && err.message) || String(err || 'Network error');
      const detail = isTimeout
        ? 'Request timed out after 20s. Check that the API server is online and reachable.'
        : /failed to fetch|networkerror|load failed/i.test(rawMsg)
          ? 'Network error (' + rawMsg + '). Check the endpoint URL, CORS headers, and extension host permissions.'
          : rawMsg;
      errors.push(label + ': ' + detail);
    }
  }

  if (results.length === 0 && errors.length === 0) {
    const msg = 'No collected rows yet for any filter with Webhook POST enabled.';
    notify('Nothing to post yet', msg);
    return { ok: false, error: msg, results, errors };
  }

  if (errors.length > 0 && results.length === 0) {
    const msg = errors.join(' | ');
    console.error('[PageRelay]', msg);
    notify('Webhook POST failed', msg);
    return { ok: false, error: msg, results, errors };
  }

  const totalRows = results.reduce((sum, r) => sum + r.rows, 0);
  if (errors.length > 0) {
    const msg = errors.join(' | ');
    console.error('[PageRelay]', msg);
    notify(
      'Webhook POST partial',
      'Posted ' + results.length + ' filter(s) (' + totalRows + ' rows), ' + errors.length + ' failed: ' + msg
    );
    return { ok: false, partial: true, error: msg, results, errors, totalRows };
  }

  notify('Webhook POST succeeded', 'Posted ' + results.length + ' filter(s) (' + totalRows + ' rows).');
  return { ok: true, results, errors: [], totalRows };
}

ext.commands.onCommand.addListener(async (command) => {
  if (command === 'download-zip') {
    await downloadSessionZip();
  }
});

${
  config.contextMenuEnabled
    ? `ext.contextMenus.onClicked.addListener(async (info) => {
  if (info.menuItemId === 'pagerelay-download-zip') {
    await downloadSessionZip();
  } else if (info.menuItemId === 'pagerelay-post-sheet') {
    await postToGoogleSheet();
  } else if (info.menuItemId === 'pagerelay-post-webhooks') {
    await postToWebhooks();
  } else if (info.menuItemId === 'pagerelay-clear-session') {
    await clearSession();
  }
});`
    : ''
}

ext.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  const replyError = (err) => {
    const errorMsg = (err && err.message) || String(err || 'Unexpected extension error.');
    console.error('[PageRelay]', errorMsg);
    sendResponse({ ok: false, error: errorMsg });
  };

  if (msg.type === 'PAGERELAY_COLLECT') {
    appendBatch(msg.batch)
      .then((res) => sendResponse({ ok: true, ...res }))
      .catch(replyError);
    return true;
  }

  if (msg.type === 'PAGERELAY_GET_SUMMARY') {
    Promise.all([getStore(), getGlobals(), getRulesList(), ext.storage.local.get(['pagerelayPaused'])])
      .then(([store, globals, rules, flags]) => {
        const urls = Object.values(store.buckets).map((ub) => ({
          urlRuleId: ub.urlRuleId,
          name: ub.name,
          filters: Object.values(ub.filters || {}).map((fb) => ({
            filterId: fb.filterId,
            name: fb.name,
            sheetName: fb.sheetName || '',
            outputFormat: fb.outputFormat,
            count: prepareFilterRecords(fb).records.length,
          })),
        }));
        const dedupedTotal = urls.reduce(
          (sum, u) => sum + u.filters.reduce((s, f) => s + f.count, 0),
          0
        );
        const webhookTargets = findFilterWebhookEntries(rules);
        const webhooksConfigured = webhookTargets.some((t) =>
          /^https:\\/\\//i.test(String(t.webhook.url || '').trim())
        );
        sendResponse({
          ok: true,
          startedAt: store.startedAt,
          totalRows: dedupedTotal,
          duplicatesSkipped: store.duplicatesSkipped,
          urlCount: urls.filter((u) => u.filters.some((f) => f.count > 0)).length,
          urls,
          paused: Boolean(flags.pagerelayPaused),
          googleSheetsEnabled: Boolean(globals.googleSheetsEnabled),
          googleSheetsConfigured: /^https:\\/\\//i.test(String(globals.googleSheetsWebhookUrl || '').trim()),
          webhooksEnabled: webhookTargets.length > 0,
          webhooksConfigured,
        });
      })
      .catch(replyError);
    return true;
  }

  if (msg.type === 'PAGERELAY_TOGGLE_PAUSE') {
    ext.storage.local
      .get(['pagerelayPaused'])
      .then(async (flags) => {
        const next = !Boolean(flags.pagerelayPaused);
        await ext.storage.local.set({ pagerelayPaused: next });
        const store = await getStore();
        await refreshBadge(store, next);
        sendResponse({ ok: true, paused: next });
      })
      .catch(replyError);
    return true;
  }

  if (msg.type === 'PAGERELAY_DOWNLOAD_ZIP') {
    downloadSessionZip().then((res) => sendResponse(res)).catch(replyError);
    return true;
  }

  if (msg.type === 'PAGERELAY_POST_SHEET') {
    postToGoogleSheet().then((res) => sendResponse(res)).catch(replyError);
    return true;
  }

  if (msg.type === 'PAGERELAY_POST_WEBHOOKS') {
    postToWebhooks().then((res) => sendResponse(res)).catch(replyError);
    return true;
  }

  if (msg.type === 'PAGERELAY_CLEAR') {
    clearSession().then((res) => sendResponse(res)).catch(replyError);
    return true;
  }

  if (msg.type === 'PAGERELAY_PICKER_SAVED') {
    notify('Selector filter added', 'Matched ' + msg.matchCount + ' items with: ' + msg.selector);
  }
});
`;
}

function generatePopupHtml(config: ExtensionConfig): string {
  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <title>${escapeHtml(config.extensionName || 'PageRelay Collector')}</title>
    <link rel="stylesheet" href="popup.css" />
  </head>
  <body>
    <div class="shell">
      <header class="header">
        <div>
          <h1>PageRelay</h1>
          <p class="subtitle" id="active-state">Collecting passively by URL &amp; filter</p>
        </div>
        <div class="header-actions">
          <button id="toggle-pause" class="link-btn">Pause</button>
          <button id="open-options" class="link-btn">Rules</button>
        </div>
      </header>

      <section class="stats-grid">
        <div class="stat">
          <span class="stat-label">Rows</span>
          <strong id="total-rows">0</strong>
        </div>
        <div class="stat">
          <span class="stat-label">URLs</span>
          <strong id="url-count">0</strong>
        </div>
        <div class="stat">
          <span class="stat-label">Deduped</span>
          <strong id="dupes-skipped">0</strong>
        </div>
      </section>

      <section class="group-card">
        <div class="group-title">Collected by URL → filter</div>
        <div id="group-list" class="group-list">
          <p class="empty">Browse a configured URL to start collecting.</p>
        </div>
      </section>

      <div class="actions">
        <button id="btn-download" class="btn-primary">Download .zip Archive</button>
        <button id="btn-post-sheet" class="btn-sheets" hidden>Post to Google Sheet</button>
        <button id="btn-post-webhook" class="btn-webhook" hidden>Post to API Webhook</button>
        <div class="action-grid-3">
          <button id="btn-capture" class="btn-secondary">Capture Now</button>
          <button id="btn-pick" class="btn-secondary">Pick Rows</button>
          <button id="btn-clear" class="btn-danger">Clear Data</button>
        </div>
      </div>

      <p class="shortcut-note">Shortcut: <kbd>${escapeHtml(config.shortcutKey)}</kbd> downloads ZIP</p>
      <div id="status-box" class="status" hidden></div>
    </div>
    <script src="popup.js"></script>
  </body>
</html>
`;
}

function generatePopupCss(): string {
  return `* { box-sizing: border-box; }
body {
  margin: 0;
  width: 360px;
  font-family: system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
  background: #f8fafc;
  color: #0f172a;
}
.shell { padding: 16px; }
.header {
  display: flex;
  justify-content: space-between;
  align-items: flex-start;
  gap: 8px;
  margin-bottom: 14px;
}
h1 { margin: 0; font-size: 16px; font-weight: 700; letter-spacing: -0.02em; }
.subtitle { margin: 3px 0 0; font-size: 11px; color: #64748b; }
.header-actions { display: flex; gap: 6px; }
.link-btn {
  background: #fff;
  border: 1px solid #cbd5e1;
  border-radius: 6px;
  padding: 5px 9px;
  font-size: 11px;
  font-weight: 600;
  color: #334155;
  cursor: pointer;
}
.link-btn:hover { background: #f1f5f9; }
.link-btn.paused { border-color: #d97706; background: #fffbeb; color: #92400e; }
.stats-grid {
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  gap: 8px;
  margin-bottom: 12px;
}
.stat {
  background: #fff;
  border: 1px solid #e2e8f0;
  border-radius: 9px;
  padding: 8px 10px;
}
.stat-label { display: block; font-size: 10px; color: #64748b; }
.stat strong { display: block; margin-top: 2px; font-size: 16px; font-variant-numeric: tabular-nums; }
.group-card {
  background: #fff;
  border: 1px solid #e2e8f0;
  border-radius: 10px;
  padding: 10px 12px;
  margin-bottom: 14px;
}
.group-title { font-size: 11px; font-weight: 600; color: #475569; margin-bottom: 6px; }
.group-list { max-height: 150px; overflow-y: auto; }
.url-block { padding: 5px 0; border-top: 1px solid #f1f5f9; }
.url-block:first-child { border-top: none; padding-top: 2px; }
.url-head { font-size: 12px; font-weight: 600; color: #0f172a; margin-bottom: 2px; }
.filter-row {
  display: flex;
  justify-content: space-between;
  gap: 8px;
  padding: 2px 0 2px 10px;
  font-size: 11px;
  color: #475569;
}
.filter-meta { font-family: ui-monospace, monospace; font-size: 10px; font-variant-numeric: tabular-nums; }
.empty { margin: 4px 0; font-size: 12px; color: #94a3b8; }
.actions { display: flex; flex-direction: column; gap: 8px; }
.btn-primary {
  width: 100%;
  padding: 10px 14px;
  background: #0f172a;
  color: #fff;
  border: none;
  border-radius: 8px;
  font-size: 13px;
  font-weight: 600;
  cursor: pointer;
}
.btn-primary:hover { background: #1e293b; }
.btn-primary:disabled { opacity: 0.5; cursor: not-allowed; }
.btn-sheets {
  width: 100%;
  padding: 9px 14px;
  background: #15803d;
  color: #fff;
  border: none;
  border-radius: 8px;
  font-size: 13px;
  font-weight: 600;
  cursor: pointer;
}
.btn-sheets:hover { background: #166534; }
.btn-sheets:disabled { opacity: 0.5; cursor: not-allowed; }
.btn-webhook {
  width: 100%;
  padding: 9px 14px;
  background: #1d4ed8;
  color: #fff;
  border: none;
  border-radius: 8px;
  font-size: 13px;
  font-weight: 600;
  cursor: pointer;
}
.btn-webhook:hover { background: #1e40af; }
.btn-webhook:disabled { opacity: 0.5; cursor: not-allowed; }
.action-grid-3 { display: grid; grid-template-columns: 1fr 1fr 1fr; gap: 6px; }
.btn-secondary {
  padding: 8px 10px;
  background: #fff;
  border: 1px solid #cbd5e1;
  border-radius: 8px;
  font-size: 12px;
  font-weight: 600;
  color: #0f172a;
  cursor: pointer;
}
.btn-secondary:hover { background: #f1f5f9; }
.btn-danger {
  padding: 8px 10px;
  background: #fff;
  border: 1px solid #fecaca;
  border-radius: 8px;
  font-size: 12px;
  font-weight: 600;
  color: #b91c1c;
  cursor: pointer;
}
.btn-danger:hover { background: #fef2f2; }
.btn-danger.confirming { background: #b91c1c; color: #fff; border-color: #b91c1c; }
.shortcut-note { margin: 10px 0 0; font-size: 11px; color: #64748b; text-align: center; }
kbd {
  font-family: ui-monospace, SFMono-Regular, monospace;
  font-size: 10px;
  padding: 2px 5px;
  border-radius: 4px;
  border: 1px solid #cbd5e1;
  background: #fff;
  color: #0f172a;
}
.status {
  margin-top: 10px;
  padding: 8px 10px;
  border-radius: 8px;
  font-size: 12px;
  line-height: 1.4;
  overflow-wrap: anywhere;
}
.status.ok { background: #f0fdf4; border: 1px solid #bbf7d0; color: #166534; }
.status.err { background: #fef2f2; border: 1px solid #fecaca; color: #991b1b; }
`;
}

function generatePopupJs(): string {
  return `const ext = typeof browser !== 'undefined' ? browser : chrome;
let clearArmed = false;
let clearTimer = null;

function showStatus(text, isError) {
  const box = document.getElementById('status-box');
  box.hidden = false;
  box.textContent = text;
  box.className = 'status ' + (isError ? 'err' : 'ok');
}

function renderSummary(summary) {
  if (!summary) return;
  document.getElementById('total-rows').textContent = summary.totalRows.toLocaleString();
  document.getElementById('url-count').textContent = String(summary.urlCount);
  document.getElementById('dupes-skipped').textContent = summary.duplicatesSkipped.toLocaleString();
  document.getElementById('btn-download').disabled = summary.totalRows === 0;
  const sheetBtn = document.getElementById('btn-post-sheet');
  sheetBtn.hidden = !summary.googleSheetsEnabled;
  sheetBtn.disabled = summary.totalRows === 0 || !summary.googleSheetsConfigured;
  sheetBtn.title = !summary.googleSheetsConfigured
    ? 'Set your Google Sheets Web App URL in Rules (Settings)'
    : 'Overwrite each filter tab in your Google Sheet';
  const whBtn = document.getElementById('btn-post-webhook');
  whBtn.hidden = !summary.webhooksEnabled;
  whBtn.disabled = summary.totalRows === 0;
  whBtn.title = !summary.webhooksConfigured
    ? 'Click to see configuration error, or set Webhook URL / API token in Rules (Options)'
    : 'POST JSON snapshot(s) to configured Webhook API endpoints';

  const pauseBtn = document.getElementById('toggle-pause');
  const stateLabel = document.getElementById('active-state');
  if (summary.paused) {
    pauseBtn.textContent = 'Resume';
    pauseBtn.classList.add('paused');
    stateLabel.textContent = 'Collection paused';
  } else {
    pauseBtn.textContent = 'Pause';
    pauseBtn.classList.remove('paused');
    stateLabel.textContent = 'Collecting passively by URL & filter';
  }

  const list = document.getElementById('group-list');
  list.replaceChildren();
  const activeUrls = (summary.urls || []).filter((u) => (u.filters || []).some((f) => f.count > 0));
  if (activeUrls.length === 0) {
    const p = document.createElement('p');
    p.className = 'empty';
    p.textContent = 'Browse a configured URL to start collecting.';
    list.appendChild(p);
    return;
  }

  for (const urlGroup of activeUrls) {
    const block = document.createElement('div');
    block.className = 'url-block';
    const head = document.createElement('div');
    head.className = 'url-head';
    head.textContent = urlGroup.name;
    block.appendChild(head);

    for (const flt of urlGroup.filters) {
      if (!flt.count) continue;
      const row = document.createElement('div');
      row.className = 'filter-row';
      const label = document.createElement('span');
      label.textContent = flt.name;
      const meta = document.createElement('span');
      meta.className = 'filter-meta';
      meta.textContent = flt.count.toLocaleString() + ' · ' + flt.outputFormat;
      row.appendChild(label);
      row.appendChild(meta);
      block.appendChild(row);
    }
    list.appendChild(block);
  }
}

async function refreshSummary() {
  try {
    const summary = await ext.runtime.sendMessage({ type: 'PAGERELAY_GET_SUMMARY' });
    if (summary && summary.ok === false) {
      showStatus(summary.error || 'Could not load session summary.', true);
      return;
    }
    renderSummary(summary);
  } catch (err) {
    showStatus('Could not reach extension background: ' + ((err && err.message) || 'try reloading the extension.'), true);
  }
}

document.getElementById('btn-download').addEventListener('click', async () => {
  try {
    const res = await ext.runtime.sendMessage({ type: 'PAGERELAY_DOWNLOAD_ZIP' });
    if (res && res.ok) {
      showStatus('Downloaded ' + res.filename + ' (' + res.fileCount + ' files, ' + res.sizeKb + ' KB).', false);
    } else {
      showStatus((res && res.error) || 'ZIP download failed.', true);
    }
  } catch (err) {
    showStatus('ZIP download failed: ' + ((err && err.message) || 'Unexpected error.'), true);
  }
});

document.getElementById('btn-post-sheet').addEventListener('click', async () => {
  const btn = document.getElementById('btn-post-sheet');
  btn.disabled = true;
  btn.textContent = 'Posting…';
  try {
    const res = await ext.runtime.sendMessage({ type: 'PAGERELAY_POST_SHEET' });
    if (res && res.ok) {
      const details = Array.isArray(res.updated)
        ? ' (' + res.updated.map((u) => u.sheetName + ': ' + u.rows).join(', ') + ')'
        : '';
      showStatus('Updated ' + res.sheetCount + ' sheet tab(s)' + details + '.', false);
    } else {
      showStatus((res && res.error) || 'Could not post to Google Sheet.', true);
    }
  } catch (err) {
    showStatus('Could not post to Google Sheet: ' + ((err && err.message) || 'Unexpected error.'), true);
  } finally {
    btn.textContent = 'Post to Google Sheet';
    try {
      const summary = await ext.runtime.sendMessage({ type: 'PAGERELAY_GET_SUMMARY' });
      if (summary && summary.ok !== false) renderSummary(summary);
    } catch (_) {}
  }
});

document.getElementById('btn-post-webhook').addEventListener('click', async () => {
  const btn = document.getElementById('btn-post-webhook');
  btn.disabled = true;
  btn.textContent = 'Posting JSON…';
  try {
    const res = await ext.runtime.sendMessage({ type: 'PAGERELAY_POST_WEBHOOKS' });
    if (res && res.ok) {
      const details = Array.isArray(res.results)
        ? ' (' + res.results.map((r) => r.filterName + ': ' + r.rows).join(', ') + ')'
        : '';
      showStatus('Posted ' + res.results.length + ' webhook snapshot(s)' + details + '.', false);
    } else if (res && res.partial && Array.isArray(res.results)) {
      const okPart = res.results.map((r) => r.filterName + ': ' + r.rows).join(', ');
      showStatus('Partial POST — succeeded: ' + okPart + '. Failed: ' + (res.error || 'Unknown error.'), true);
    } else {
      showStatus((res && res.error) || 'Could not post to Webhook API.', true);
    }
  } catch (err) {
    showStatus('Could not post to Webhook API: ' + ((err && err.message) || 'Unexpected error.'), true);
  } finally {
    btn.textContent = 'Post to API Webhook';
    try {
      const summary = await ext.runtime.sendMessage({ type: 'PAGERELAY_GET_SUMMARY' });
      if (summary && summary.ok !== false) renderSummary(summary);
    } catch (_) {}
  }
});

document.getElementById('btn-clear').addEventListener('click', async () => {
  const btn = document.getElementById('btn-clear');
  if (!clearArmed) {
    clearArmed = true;
    btn.textContent = 'Confirm Discard?';
    btn.classList.add('confirming');
    clearTimer = setTimeout(() => {
      clearArmed = false;
      btn.textContent = 'Clear Data';
      btn.classList.remove('confirming');
    }, 3500);
    return;
  }
  if (clearTimer) clearTimeout(clearTimer);
  clearArmed = false;
  btn.textContent = 'Clear Data';
  btn.classList.remove('confirming');
  try {
    const res = await ext.runtime.sendMessage({ type: 'PAGERELAY_CLEAR' });
    if (res && res.ok === false) {
      showStatus(res.error || 'Could not clear collected data.', true);
      return;
    }
    showStatus('All collected data discarded.', false);
    await refreshSummary();
  } catch (err) {
    showStatus('Could not clear collected data: ' + ((err && err.message) || 'Unexpected error.'), true);
  }
});

document.getElementById('toggle-pause').addEventListener('click', async () => {
  try {
    const res = await ext.runtime.sendMessage({ type: 'PAGERELAY_TOGGLE_PAUSE' });
    if (res && res.ok === false) {
      showStatus(res.error || 'Could not toggle pause state.', true);
      return;
    }
    await refreshSummary();
  } catch (err) {
    showStatus('Could not toggle pause state: ' + ((err && err.message) || 'Unexpected error.'), true);
  }
});

document.getElementById('btn-capture').addEventListener('click', async () => {
  try {
    const [tab] = await ext.tabs.query({ active: true, currentWindow: true });
    if (!tab || !tab.id) {
      showStatus('No active tab found.', true);
      return;
    }
    const res = await ext.tabs.sendMessage(tab.id, { type: 'PAGERELAY_CAPTURE_NOW' });
    setTimeout(() => { refreshSummary(); }, 180);
    const errText = res && Array.isArray(res.errors) && res.errors.length > 0
      ? ' Errors: ' + res.errors.join(' | ')
      : '';
    if (res && res.paused) {
      showStatus('Collection is paused — click Resume first.', true);
    } else if (res && res.matchedRules === 0) {
      showStatus('Current URL does not match any enabled URL rule.', true);
    } else if (res && res.rowCount > 0) {
      const preview = res.sampleRow
        ? ' Sample: ' + JSON.stringify(res.sampleRow).slice(0, 140)
        : '';
      showStatus('Captured ' + res.rowCount + ' row(s).' + preview + errText, Boolean(errText));
    } else if (errText) {
      showStatus('Capture finished with errors.' + errText, true);
    } else {
      showStatus('0 rows matched on this page. Check your row selector.', true);
    }
  } catch (err) {
    showStatus(
      'Could not reach page script (' + ((err && err.message) || 'refresh the tab once') + '). Make sure this URL matches a rule.',
      true
    );
  }
});

document.getElementById('btn-pick').addEventListener('click', async () => {
  try {
    const [tab] = await ext.tabs.query({ active: true, currentWindow: true });
    if (!tab || !tab.id) {
      showStatus('No active tab found.', true);
      return;
    }
    await ext.tabs.sendMessage(tab.id, { type: 'PAGERELAY_START_PICKER' });
    window.close();
  } catch (err) {
    showStatus(
      'Could not start element picker (' + ((err && err.message) || 'refresh the tab once') + '). Restricted browser pages are not supported.',
      true
    );
  }
});

document.getElementById('open-options').addEventListener('click', () => {
  ext.runtime.openOptionsPage();
});

refreshSummary();
`;
}

function generateOptionsHtml(): string {
  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <title>PageRelay URL &amp; Filter Rules</title>
    <style>
      * { box-sizing: border-box; }
      body { font-family: system-ui, -apple-system, sans-serif; background: #f8fafc; color: #0f172a; margin: 0; padding: 28px 20px; }
      .wrap { max-width: 960px; margin: 0 auto; }
      .top { display: flex; justify-content: space-between; align-items: flex-end; gap: 16px; margin-bottom: 20px; border-bottom: 1px solid #e2e8f0; padding-bottom: 16px; }
      h1 { margin: 0; font-size: 20px; }
      .lead { margin: 4px 0 0; color: #64748b; font-size: 13px; }
      .toolbar { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; }
      button, .file-btn {
        border: 1px solid #cbd5e1;
        background: #fff;
        color: #0f172a;
        border-radius: 7px;
        padding: 7px 12px;
        font-size: 12px;
        font-weight: 600;
        cursor: pointer;
        display: inline-flex;
        align-items: center;
      }
      button:hover, .file-btn:hover { background: #f1f5f9; }
      button.primary { background: #0f172a; color: #fff; border-color: #0f172a; }
      button.primary:hover { background: #1e293b; }
      button.danger { color: #b91c1c; border-color: #fecaca; }
      button.danger:hover { background: #fef2f2; }
      button.danger.confirming { background: #b91c1c; color: #fff; border-color: #b91c1c; }
      button.sm, .file-btn.sm { padding: 4px 8px; font-size: 11px; border-radius: 6px; }
      .url-card { background: #fff; border: 1px solid #e2e8f0; border-radius: 12px; padding: 18px; margin-bottom: 16px; }
      .url-card.disabled { opacity: 0.72; background: #f8fafc; }
      .url-head { display: grid; grid-template-columns: auto 1fr 1.4fr auto; gap: 10px; align-items: end; margin-bottom: 12px; }
      .url-actions { display: flex; flex-wrap: wrap; gap: 6px; align-items: center; }
      label { display: block; font-size: 11px; font-weight: 600; color: #475569; }
      input, select { display: block; width: 100%; margin-top: 4px; padding: 7px 9px; border: 1px solid #cbd5e1; border-radius: 6px; font-size: 12px; background: #fff; }
      input:disabled { background: #f1f5f9; color: #94a3b8; }
      .flt { border-top: 1px solid #e2e8f0; padding-top: 12px; margin-top: 12px; }
      .flt.disabled { opacity: 0.68; }
      .flt-top { display: flex; flex-wrap: wrap; justify-content: space-between; align-items: center; gap: 8px; margin-bottom: 8px; }
      .flt-actions { display: flex; flex-wrap: wrap; gap: 6px; align-items: center; }
      .flt-grid { display: grid; grid-template-columns: 1.2fr 0.9fr 0.8fr 1.1fr; gap: 8px; align-items: end; }
      .flt-grid-5 { display: grid; grid-template-columns: 1.1fr 0.85fr 0.75fr 1fr 1fr; gap: 8px; align-items: end; }
      .flt-sub { display: grid; grid-template-columns: auto auto auto 1fr 1fr 0.65fr 0.85fr; gap: 8px; margin-top: 8px; align-items: end; }
      .check { display: inline-flex; align-items: center; gap: 6px; font-size: 12px; color: #334155; font-weight: 500; margin-right: 8px; padding-bottom: 6px; white-space: nowrap; }
      .check.inline { padding-bottom: 0; margin-right: 0; }
      .check input { width: auto; margin: 0; }
      .dirty-pill { font-size: 11px; font-weight: 600; color: #b45309; background: #fffbeb; border: 1px solid #fcd34d; padding: 4px 8px; border-radius: 6px; }
      .toolbar-sub { display: flex; flex-wrap: wrap; justify-content: space-between; align-items: center; gap: 10px; margin-bottom: 14px; font-size: 12px; color: #475569; }
      .notice { margin-bottom: 14px; padding: 9px 12px; border-radius: 8px; font-size: 12px; background: #f0fdf4; border: 1px solid #bbf7d0; color: #166534; }
      .notice.err { background: #fef2f2; border-color: #fecaca; color: #991b1b; }
      .globals { background: #fff; border: 1px solid #e2e8f0; border-radius: 12px; padding: 16px 18px; margin-bottom: 14px; display: grid; grid-template-columns: 1.5fr 1fr 1fr auto; gap: 12px; align-items: end; }
      .sheets-card { background: #fff; border: 1px solid #e2e8f0; border-radius: 12px; padding: 16px 18px; margin-bottom: 20px; display: grid; grid-template-columns: auto 1fr; gap: 12px 16px; align-items: end; }
      .sheets-hint { grid-column: 1 / -1; margin: 0; font-size: 11px; color: #64748b; line-height: 1.45; }
      textarea { display: block; width: 100%; margin-top: 4px; padding: 7px 9px; border: 1px solid #cbd5e1; border-radius: 6px; font-size: 11px; font-family: ui-monospace, monospace; resize: vertical; background: #fff; }
      .wh-box, .fields-box { margin-top: 10px; border: 1px solid #e2e8f0; border-radius: 8px; background: #f8fafc; padding: 8px 10px; }
      .wh-box summary, .fields-box summary { cursor: pointer; font-size: 12px; font-weight: 600; color: #334155; }
      .wh-grid { display: grid; grid-template-columns: 1fr 1fr 1fr; gap: 8px; margin-top: 8px; align-items: end; }
      .wh-grid-2 { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; margin-top: 8px; align-items: end; }
      .field-list { display: flex; flex-direction: column; gap: 8px; margin-top: 8px; }
      .field-row { display: grid; grid-template-columns: 1fr 1.3fr 0.7fr 0.75fr 1fr 0.65fr auto; gap: 6px; align-items: end; padding: 8px; background: #fff; border: 1px solid #e2e8f0; border-radius: 6px; }
      .field-empty { margin: 8px 0 0; font-size: 11px; color: #64748b; }
      .wh-note { margin: 6px 0 0; font-size: 11px; color: #64748b; }
      .persist-note { font-size: 11px; color: #64748b; }
      @media (max-width: 820px) {
        .url-head, .flt-grid, .flt-grid-5, .flt-sub, .globals, .field-row { grid-template-columns: 1fr 1fr; }
      }
    </style>
  </head>
  <body>
    <div class="wrap">
      <div class="top">
        <div>
          <h1>PageRelay URL &amp; Filter Rules</h1>
          <p class="lead">Edit every URL rule, filter, column selector, regex, and webhook directly in this extension. Settings persist across extension updates.</p>
        </div>
        <div class="toolbar">
          <button id="add-url">+ Add URL</button>
          <button id="export-all">Export All</button>
          <label class="file-btn">Import (Merge)<input id="import-merge" type="file" accept=".json" hidden /></label>
          <label class="file-btn">Import (Replace)<input id="import-replace" type="file" accept=".json" hidden /></label>
          <button id="reset-defaults" class="danger">Reset Defaults</button>
          <button id="save-all" class="primary">Save Rules</button>
        </div>
      </div>

      <div class="toolbar-sub">
        <span class="check inline"><input id="exportIncludeTokens" type="checkbox" /> Include API tokens when exporting (for private backups)</span>
        <span id="dirty-indicator" class="dirty-pill" hidden>Unsaved changes — click Save Rules</span>
        <span class="persist-note">Saved rules persist in local browser storage across updates.</span>
      </div>

      <div id="notice" class="notice" hidden></div>

      <div class="globals">
        <label>ZIP Filename Template<input id="zipFilenameTemplate" type="text" /></label>
        <label>Max Session Rows<input id="maxSessionRows" type="number" min="100" max="100000" /></label>
        <label>Capture Throttle (ms)<input id="minCaptureIntervalMs" type="number" min="300" max="15000" /></label>
        <span class="check"><input id="clearOnBrowserRestart" type="checkbox" /> Clear on restart</span>
      </div>

      <div class="sheets-card">
        <span class="check"><input id="googleSheetsEnabled" type="checkbox" /> Enable Google Sheets POST</span>
        <label>Google Sheets Web App URL<input id="googleSheetsWebhookUrl" type="url" placeholder="https://script.google.com/macros/s/.../exec" /></label>
        <p class="sheets-hint">When enabled, clicking <strong>Post to Google Sheet</strong> in the popup sends each filter to its own sheet tab and overwrites it in place (clearing contents instead of deleting the tab so referencing formulas keep updating). Deploy <code>apps-script/Code.gs</code> as a Web app inside your Google Sheet (Execute as: Me, Access: Anyone) and paste the <code>/exec</code> URL above.</p>
      </div>

      <div id="rules-container"></div>
    </div>
    <script src="options.js"></script>
  </body>
</html>
`;
}

function generateOptionsJs(config: ExtensionConfig): string {
  const defaultGlobals = {
    zipFilenameTemplate: config.zipFilenameTemplate.trim(),
    maxSessionRows: config.maxSessionRows,
    minCaptureIntervalMs: config.minCaptureIntervalMs,
    clearOnBrowserRestart: config.clearOnBrowserRestart,
    googleSheetsEnabled: Boolean(config.googleSheetsEnabled),
    googleSheetsWebhookUrl: (config.googleSheetsWebhookUrl || '').trim(),
  };

  return `const ext = typeof browser !== 'undefined' ? browser : chrome;
const DEFAULT_RULES = ${safeJson(config.urlRules)};
const DEFAULT_GLOBALS = ${safeJson(defaultGlobals)};

let rules = [];
let dirty = false;
let resetConfirmTimer = null;

function setDirty(flag) {
  dirty = Boolean(flag);
  const pill = document.getElementById('dirty-indicator');
  if (pill) pill.hidden = !dirty;
}

let noticeTimer = null;
function showNotice(msg, isError) {
  const el = document.getElementById('notice');
  if (noticeTimer) clearTimeout(noticeTimer);
  el.hidden = false;
  el.textContent = msg;
  el.className = 'notice' + (isError ? ' err' : '');
  if (!isError) {
    noticeTimer = setTimeout(() => { el.hidden = true; }, 4500);
  }
}

function downloadJson(obj, filename) {
  const blob = new Blob([JSON.stringify(obj, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function slug(s) {
  return String(s || 'rule').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'rule';
}

function uid(prefix) {
  return prefix + '_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 6);
}

function makeEl(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined && text !== null) node.textContent = String(text);
  return node;
}

function makeLabeledInput(labelText, attrs) {
  const label = makeEl('label', '', labelText);
  const input = document.createElement('input');
  for (const [key, val] of Object.entries(attrs || {})) {
    if (val === undefined || val === null) continue;
    if (key === 'dataset') {
      for (const [dk, dv] of Object.entries(val)) input.dataset[dk] = String(dv);
    } else if (key === 'value') {
      input.value = String(val);
    } else if (key === 'checked') {
      input.checked = Boolean(val);
    } else if (key === 'disabled') {
      input.disabled = Boolean(val);
    } else {
      input.setAttribute(key, String(val));
    }
  }
  label.appendChild(input);
  return label;
}

function makeLabeledTextarea(labelText, value, attrs) {
  const label = makeEl('label', '', labelText);
  const ta = document.createElement('textarea');
  ta.rows = 2;
  for (const [key, val] of Object.entries(attrs || {})) {
    if (val === undefined || val === null) continue;
    if (key === 'dataset') {
      for (const [dk, dv] of Object.entries(val)) ta.dataset[dk] = String(dv);
    } else {
      ta.setAttribute(key, String(val));
    }
  }
  ta.value = value == null ? '' : String(value);
  label.appendChild(ta);
  return label;
}

function makeLabeledSelect(labelText, options, selectedValue, dataset) {
  const label = makeEl('label', '', labelText);
  const select = document.createElement('select');
  for (const [dk, dv] of Object.entries(dataset || {})) select.dataset[dk] = String(dv);
  for (const opt of options) {
    const o = document.createElement('option');
    o.value = opt.value;
    o.textContent = opt.label;
    if (opt.value === selectedValue) o.selected = true;
    select.appendChild(o);
  }
  label.appendChild(select);
  return label;
}

function makeCheckbox(labelText, checked, dataset, extraClass) {
  const span = makeEl('span', extraClass ? 'check ' + extraClass : 'check');
  const input = document.createElement('input');
  input.type = 'checkbox';
  input.checked = Boolean(checked);
  for (const [dk, dv] of Object.entries(dataset || {})) input.dataset[dk] = String(dv);
  span.appendChild(input);
  span.appendChild(document.createTextNode(' ' + labelText));
  return span;
}

function makeActionBtn(labelText, className, dataset) {
  const btn = makeEl('button', className, labelText);
  btn.type = 'button';
  for (const [dk, dv] of Object.entries(dataset || {})) btn.dataset[dk] = String(dv);
  return btn;
}

function makeFileBtn(labelText, className, dataset) {
  const label = makeEl('label', className ? 'file-btn ' + className : 'file-btn');
  label.appendChild(document.createTextNode(labelText));
  const input = document.createElement('input');
  input.type = 'file';
  input.accept = '.json';
  input.hidden = true;
  for (const [dk, dv] of Object.entries(dataset || {})) input.dataset[dk] = String(dv);
  label.appendChild(input);
  return label;
}

function defaultWebhook() {
  return {
    enabled: false,
    url: '',
    method: 'POST',
    authType: 'bearer',
    authHeaderName: 'X-API-Key',
    authToken: '',
    customHeaders: '',
    payloadMode: 'rows',
    timestampKey: 'captured_at',
    groupsKey: 'records',
    groupByColumn: '',
    groupFieldMap: '',
    itemsKey: 'items',
    itemFieldMap: '',
    coerceNumbers: true,
    aggregateItems: false,
    itemKeyFields: '',
  };
}

function normalizeField(raw, idx) {
  const attr = ['text', 'href', 'src', 'value', 'attr'].includes(raw && raw.attribute)
    ? raw.attribute
    : 'text';
  return {
    id: (raw && raw.id) || uid('fld'),
    column: String((raw && raw.column) || ('field_' + (idx + 1))),
    selector: String((raw && raw.selector) || ''),
    attribute: attr,
    attributeName: String((raw && raw.attributeName) || ''),
    regex: String((raw && raw.regex) || ''),
    scope: raw && raw.scope === 'page' ? 'page' : 'row',
  };
}

function normalizeFilter(raw, forceNewId) {
  const wh = raw && raw.webhook && typeof raw.webhook === 'object'
    ? { ...defaultWebhook(), ...raw.webhook }
    : defaultWebhook();
  return {
    id: forceNewId || !(raw && raw.id) ? uid('flt') : String(raw.id),
    name: String((raw && raw.name) || 'Filter'),
    enabled: !raw || raw.enabled !== false,
    strategy: ['auto', 'network', 'dom', 'selector'].includes(raw && raw.strategy) ? raw.strategy : 'auto',
    networkUrlFilter: String((raw && raw.networkUrlFilter) || ''),
    rowSelector: String((raw && raw.rowSelector) || ''),
    fields: Array.isArray(raw && raw.fields)
      ? raw.fields.filter((f) => f && typeof f === 'object').map((f, i) => normalizeField(f, i))
      : [],
    outputFormat: ['csv', 'tsv', 'json', 'jsonl'].includes(raw && raw.outputFormat) ? raw.outputFormat : 'csv',
    delimiter: raw && raw.delimiter === ';' ? ';' : ',',
    includeBom: !raw || raw.includeBom !== false,
    deduplicateRows: !raw || raw.deduplicateRows !== false,
    keyColumns: String((raw && raw.keyColumns) || ''),
    replaceMissingRows: !raw || raw.replaceMissingRows !== false,
    settleDelayMs: Math.min(5000, Math.max(250, Number(raw && raw.settleDelayMs) || 700)),
    sheetName: String((raw && raw.sheetName) || ''),
    webhook: wh,
  };
}

function normalizeRule(raw, forceNewIds) {
  return {
    id: forceNewIds || !(raw && raw.id) ? uid('url') : String(raw.id),
    name: String((raw && raw.name) || 'Website'),
    urlPattern: String((raw && raw.urlPattern) || 'https://example.com/*'),
    enabled: !raw || raw.enabled !== false,
    filters: Array.isArray(raw && raw.filters)
      ? raw.filters.filter((f) => f && typeof f === 'object').map((f) => normalizeFilter(f, forceNewIds))
      : [],
  };
}

function shouldIncludeTokensOnExport() {
  const el = document.getElementById('exportIncludeTokens');
  return Boolean(el && el.checked);
}

function prepareFilterForExport(flt, includeTokens) {
  const clone = JSON.parse(JSON.stringify(flt));
  if (!includeTokens && clone.webhook) {
    clone.webhook.authToken = '';
  }
  return clone;
}

function prepareRulesForExport(ruleList, includeTokens) {
  return (ruleList || []).map((r) => ({
    ...r,
    filters: (r.filters || []).map((f) => prepareFilterForExport(f, includeTokens)),
  }));
}

function preserveExistingTokens(incomingRules, existingRules) {
  const tokenMap = new Map();
  for (const r of existingRules || []) {
    const uKey = String(r.urlPattern || '').trim().toLowerCase();
    for (const f of r.filters || []) {
      const tok = f.webhook && typeof f.webhook.authToken === 'string' ? f.webhook.authToken.trim() : '';
      if (!tok) continue;
      const fKey = String(f.name || '').trim().toLowerCase();
      tokenMap.set(uKey + '::' + fKey, tok);
    }
  }
  for (const r of incomingRules || []) {
    const uKey = String(r.urlPattern || '').trim().toLowerCase();
    for (const f of r.filters || []) {
      if (!f.webhook) continue;
      const existingTok = f.webhook.authToken ? String(f.webhook.authToken).trim() : '';
      if (existingTok) continue;
      const fKey = String(f.name || '').trim().toLowerCase();
      const saved = tokenMap.get(uKey + '::' + fKey);
      if (saved) f.webhook.authToken = saved;
    }
  }
  return incomingRules;
}

function preserveExistingFilterTokens(incomingFilters, existingFilters) {
  const tokenMap = new Map();
  for (const f of existingFilters || []) {
    const tok = f.webhook && typeof f.webhook.authToken === 'string' ? f.webhook.authToken.trim() : '';
    if (!tok) continue;
    tokenMap.set(String(f.name || '').trim().toLowerCase(), tok);
  }
  for (const f of incomingFilters || []) {
    if (!f.webhook) continue;
    const existingTok = f.webhook.authToken ? String(f.webhook.authToken).trim() : '';
    if (existingTok) continue;
    const saved = tokenMap.get(String(f.name || '').trim().toLowerCase());
    if (saved) f.webhook.authToken = saved;
  }
  return incomingFilters;
}

function renderRules() {
  const container = document.getElementById('rules-container');
  container.replaceChildren();

  rules.forEach((rule, rIdx) => {
    const card = makeEl('div', rule.enabled === false ? 'url-card disabled' : 'url-card');
    const head = makeEl('div', 'url-head');

    head.appendChild(
      makeCheckbox('Enabled', rule.enabled !== false, { r: rIdx, k: 'enabled' })
    );
    head.appendChild(
      makeLabeledInput('URL Name', {
        value: rule.name || '',
        dataset: { r: rIdx, k: 'name' },
      })
    );
    head.appendChild(
      makeLabeledInput('URL Match Pattern (* wildcard)', {
        value: rule.urlPattern || '',
        dataset: { r: rIdx, k: 'urlPattern' },
      })
    );

    const headBtns = makeEl('div', 'url-actions');
    headBtns.appendChild(makeActionBtn('+ Filter', 'sm', { act: 'add-flt', r: rIdx }));
    headBtns.appendChild(makeFileBtn('Import Filter', 'sm', { act: 'import-flt', r: rIdx }));
    headBtns.appendChild(makeActionBtn('Export URL', 'sm', { act: 'export-url', r: rIdx }));
    headBtns.appendChild(makeActionBtn('Remove', 'sm danger', { act: 'del-url', r: rIdx }));
    head.appendChild(headBtns);
    card.appendChild(head);

    (rule.filters || []).forEach((flt, fIdx) => {
      const wh = { ...defaultWebhook(), ...(flt.webhook || {}) };
      const fields = Array.isArray(flt.fields) ? flt.fields : [];
      const box = makeEl('div', flt.enabled === false ? 'flt disabled' : 'flt');

      const topRow = makeEl('div', 'flt-top');
      topRow.appendChild(
        makeCheckbox(
          flt.name || 'Filter',
          flt.enabled !== false,
          { r: rIdx, f: fIdx, fk: 'enabled' },
          'inline'
        )
      );
      const fltActions = makeEl('div', 'flt-actions');
      fltActions.appendChild(makeActionBtn('Export Filter', 'sm', { act: 'export-flt', r: rIdx, f: fIdx }));
      fltActions.appendChild(makeActionBtn('Duplicate', 'sm', { act: 'dup-flt', r: rIdx, f: fIdx }));
      fltActions.appendChild(makeActionBtn('Delete', 'sm danger', { act: 'del-flt', r: rIdx, f: fIdx }));
      topRow.appendChild(fltActions);
      box.appendChild(topRow);

      const strategy = flt.strategy || 'auto';
      const grid = makeEl('div', strategy === 'auto' ? 'flt-grid-5' : 'flt-grid');
      grid.appendChild(
        makeLabeledInput('Filter Name', {
          value: flt.name || '',
          dataset: { r: rIdx, f: fIdx, fk: 'name' },
        })
      );
      grid.appendChild(
        makeLabeledSelect(
          'Strategy',
          [
            { value: 'auto', label: 'Auto-detect' },
            { value: 'network', label: 'Network JSON' },
            { value: 'dom', label: 'DOM Observer' },
            { value: 'selector', label: 'CSS Selector' },
          ],
          strategy,
          { r: rIdx, f: fIdx, fk: 'strategy' }
        )
      );
      grid.appendChild(
        makeLabeledSelect(
          'Format',
          [
            { value: 'csv', label: 'CSV (.csv)' },
            { value: 'tsv', label: 'TSV (.tsv)' },
            { value: 'json', label: 'JSON (.json)' },
            { value: 'jsonl', label: 'JSONL (.jsonl)' },
          ],
          flt.outputFormat || 'csv',
          { r: rIdx, f: fIdx, fk: 'outputFormat' }
        )
      );
      if (strategy === 'auto' || strategy === 'selector' || strategy === 'dom') {
        grid.appendChild(
          makeLabeledInput('Row CSS Selector', {
            placeholder: '.item, table tbody tr',
            value: flt.rowSelector || '',
            dataset: { r: rIdx, f: fIdx, fk: 'rowSelector' },
          })
        );
      }
      if (strategy === 'auto' || strategy === 'network') {
        grid.appendChild(
          makeLabeledInput('Network URL Filter', {
            placeholder: '/api/items',
            value: flt.networkUrlFilter || '',
            dataset: { r: rIdx, f: fIdx, fk: 'networkUrlFilter' },
          })
        );
      }
      box.appendChild(grid);

      const sub = makeEl('div', 'flt-sub');
      sub.appendChild(
        makeCheckbox('Dedupe', flt.deduplicateRows !== false, {
          r: rIdx,
          f: fIdx,
          fk: 'deduplicateRows',
        })
      );
      sub.appendChild(
        makeCheckbox('Delete missing', flt.replaceMissingRows !== false, {
          r: rIdx,
          f: fIdx,
          fk: 'replaceMissingRows',
        })
      );
      sub.appendChild(
        makeCheckbox('UTF-8 BOM', flt.includeBom !== false, {
          r: rIdx,
          f: fIdx,
          fk: 'includeBom',
        })
      );
      sub.appendChild(
        makeLabeledInput('Key cols (optional)', {
          placeholder: 'auto (non-numeric)',
          value: flt.keyColumns || '',
          dataset: { r: rIdx, f: fIdx, fk: 'keyColumns' },
        })
      );
      sub.appendChild(
        makeLabeledInput('Sheet tab (optional)', {
          placeholder: flt.name || 'Sheet1',
          value: flt.sheetName || '',
          dataset: { r: rIdx, f: fIdx, fk: 'sheetName' },
        })
      );
      sub.appendChild(
        makeLabeledInput('Settle (ms)', {
          type: 'number',
          min: 250,
          max: 5000,
          value: flt.settleDelayMs || 700,
          dataset: { r: rIdx, f: fIdx, fk: 'settleDelayMs' },
        })
      );
      sub.appendChild(
        makeLabeledSelect(
          'CSV Delimiter',
          [
            { value: ',', label: 'Comma (,)' },
            { value: ';', label: 'Semicolon (;)' },
          ],
          flt.delimiter === ';' ? ';' : ',',
          { r: rIdx, f: fIdx, fk: 'delimiter' }
        )
      );
      box.appendChild(sub);

      // Column / Field Mappings Editor
      const fieldsDetails = document.createElement('details');
      fieldsDetails.className = 'fields-box';
      if (fields.length > 0) fieldsDetails.open = true;
      fieldsDetails.appendChild(
        makeEl('summary', '', 'Column / Field Mappings (' + fields.length + ')')
      );

      if (fields.length === 0) {
        fieldsDetails.appendChild(
          makeEl(
            'p',
            'field-empty',
            'No custom column mappings yet — auto-detects fields unless you add explicit selectors below.'
          )
        );
      } else {
        const list = makeEl('div', 'field-list');
        fields.forEach((fld, fldIdx) => {
          const fRow = makeEl('div', 'field-row');
          fRow.appendChild(
            makeLabeledInput('Column', {
              placeholder: 'name',
              value: fld.column || '',
              dataset: { r: rIdx, f: fIdx, fld: fldIdx, mk: 'column' },
            })
          );
          fRow.appendChild(
            makeLabeledInput('CSS Selector', {
              placeholder: '.title',
              value: fld.selector || '',
              dataset: { r: rIdx, f: fIdx, fld: fldIdx, mk: 'selector' },
            })
          );
          fRow.appendChild(
            makeLabeledSelect(
              'Extract',
              [
                { value: 'text', label: 'Text' },
                { value: 'href', label: 'Href' },
                { value: 'src', label: 'Src' },
                { value: 'value', label: 'Value' },
                { value: 'attr', label: 'Attr' },
              ],
              fld.attribute || 'text',
              { r: rIdx, f: fIdx, fld: fldIdx, mk: 'attribute' }
            )
          );
          fRow.appendChild(
            makeLabeledInput('Attr name', {
              placeholder: 'data-id',
              disabled: fld.attribute !== 'attr',
              value: fld.attributeName || '',
              dataset: { r: rIdx, f: fIdx, fld: fldIdx, mk: 'attributeName' },
            })
          );
          fRow.appendChild(
            makeLabeledInput('Regex (opt.)', {
              placeholder: '(\\\\d+)',
              value: fld.regex || '',
              dataset: { r: rIdx, f: fIdx, fld: fldIdx, mk: 'regex' },
            })
          );
          fRow.appendChild(
            makeLabeledSelect(
              'Scope',
              [
                { value: 'row', label: 'Row' },
                { value: 'page', label: 'Page' },
              ],
              fld.scope === 'page' ? 'page' : 'row',
              { r: rIdx, f: fIdx, fld: fldIdx, mk: 'scope' }
            )
          );
          fRow.appendChild(
            makeActionBtn('Remove', 'sm danger', {
              act: 'del-fld',
              r: rIdx,
              f: fIdx,
              fld: fldIdx,
            })
          );
          list.appendChild(fRow);
        });
        fieldsDetails.appendChild(list);
      }

      const addFldWrap = makeEl('div');
      addFldWrap.style.marginTop = '8px';
      addFldWrap.appendChild(
        makeActionBtn('+ Add Field', 'sm', { act: 'add-fld', r: rIdx, f: fIdx })
      );
      fieldsDetails.appendChild(addFldWrap);
      box.appendChild(fieldsDetails);

      const whDetails = document.createElement('details');
      whDetails.className = 'wh-box';
      if (wh.enabled) whDetails.open = true;
      whDetails.appendChild(
        makeEl('summary', '', 'API Webhook POST' + (wh.enabled ? ' (Enabled)' : ''))
      );

      const row1 = makeEl('div', 'wh-grid-2');
      row1.appendChild(
        makeCheckbox('Enable POST to JSON Webhook', wh.enabled, {
          r: rIdx,
          f: fIdx,
          wk: 'enabled',
        })
      );
      row1.appendChild(
        makeLabeledSelect(
          'Method',
          [
            { value: 'POST', label: 'POST' },
            { value: 'PUT', label: 'PUT' },
          ],
          wh.method === 'PUT' ? 'PUT' : 'POST',
          { r: rIdx, f: fIdx, wk: 'method' }
        )
      );
      whDetails.appendChild(row1);

      const row2 = makeEl('div', 'wh-grid-2');
      row2.appendChild(
        makeLabeledInput('Endpoint URL', {
          type: 'url',
          placeholder: 'https://api.example.com/v1/snapshot',
          value: wh.url || '',
          dataset: { r: rIdx, f: fIdx, wk: 'url' },
        })
      );
      row2.appendChild(
        makeLabeledSelect(
          'Auth',
          [
            { value: 'bearer', label: 'Bearer token' },
            { value: 'header', label: 'Custom header' },
            { value: 'none', label: 'None' },
          ],
          wh.authType || 'bearer',
          { r: rIdx, f: fIdx, wk: 'authType' }
        )
      );
      whDetails.appendChild(row2);

      const row3 = makeEl('div', 'wh-grid-2');
      row3.appendChild(
        makeLabeledInput('Auth Header (if custom)', {
          placeholder: 'X-API-Key',
          value: wh.authHeaderName || '',
          dataset: { r: rIdx, f: fIdx, wk: 'authHeaderName' },
        })
      );
      row3.appendChild(
        makeLabeledInput('API Token / Key', {
          type: 'password',
          autocomplete: 'off',
          placeholder: 'Stored locally only',
          value: wh.authToken || '',
          dataset: { r: rIdx, f: fIdx, wk: 'authToken' },
        })
      );
      whDetails.appendChild(row3);

      const row4 = makeEl('div', 'wh-grid');
      row4.appendChild(
        makeLabeledSelect(
          'Payload shape',
          [
            { value: 'rows', label: 'Flat rows' },
            { value: 'grouped', label: 'Grouped snapshot' },
          ],
          wh.payloadMode === 'grouped' ? 'grouped' : 'rows',
          { r: rIdx, f: fIdx, wk: 'payloadMode' }
        )
      );
      row4.appendChild(
        makeLabeledInput('Timestamp key', {
          placeholder: 'captured_at',
          value: wh.timestampKey || '',
          dataset: { r: rIdx, f: fIdx, wk: 'timestampKey' },
        })
      );
      row4.appendChild(
        makeLabeledInput('Top-level array key', {
          placeholder: wh.payloadMode === 'grouped' ? 'groups' : 'records',
          value: wh.groupsKey || '',
          dataset: { r: rIdx, f: fIdx, wk: 'groupsKey' },
        })
      );
      whDetails.appendChild(row4);

      const row5 = makeEl('div', 'wh-grid-2');
      row5.appendChild(
        makeLabeledInput('Group-by column (grouped mode)', {
          placeholder: 'location',
          value: wh.groupByColumn || '',
          dataset: { r: rIdx, f: fIdx, wk: 'groupByColumn' },
        })
      );
      row5.appendChild(
        makeLabeledInput('Items array key (grouped mode)', {
          placeholder: 'items',
          value: wh.itemsKey || '',
          dataset: { r: rIdx, f: fIdx, wk: 'itemsKey' },
        })
      );
      row5.appendChild(
        makeLabeledTextarea('Group fields (json_key=column)', wh.groupFieldMap, {
          dataset: { r: rIdx, f: fIdx, wk: 'groupFieldMap' },
        })
      );
      row5.appendChild(
        makeLabeledTextarea('Item fields (json_key=column)', wh.itemFieldMap, {
          dataset: { r: rIdx, f: fIdx, wk: 'itemFieldMap' },
        })
      );
      whDetails.appendChild(row5);

      const row6 = makeEl('div', 'wh-grid-2');
      row6.appendChild(
        makeCheckbox('Convert numeric strings to numbers', wh.coerceNumbers !== false, {
          r: rIdx,
          f: fIdx,
          wk: 'coerceNumbers',
        })
      );
      row6.appendChild(
        makeCheckbox('Sum duplicate items (merge numbers)', wh.aggregateItems, {
          r: rIdx,
          f: fIdx,
          wk: 'aggregateItems',
        })
      );
      whDetails.appendChild(row6);

      const row7 = makeEl('div', 'wh-grid-2');
      row7.appendChild(
        makeLabeledInput('Item key fields (when summing)', {
          placeholder: 'auto (non-numeric, e.g. name)',
          value: wh.itemKeyFields || '',
          dataset: { r: rIdx, f: fIdx, wk: 'itemKeyFields' },
        })
      );
      row7.appendChild(
        makeLabeledTextarea('Extra headers (Header: value lines)', wh.customHeaders, {
          dataset: { r: rIdx, f: fIdx, wk: 'customHeaders' },
        })
      );
      whDetails.appendChild(row7);

      whDetails.appendChild(
        makeEl(
          'p',
          'wh-note',
          'Tokens are omitted on export unless "Include API tokens when exporting" is checked, and remain in local storage across extension updates.'
        )
      );

      box.appendChild(whDetails);
      card.appendChild(box);
    });

    container.appendChild(card);
  });

  function applyFieldUpdate(t, shouldRerender) {
    const rIdx = Number(t.dataset.r);
    const fIdx = t.dataset.f !== undefined ? Number(t.dataset.f) : null;
    const fldIdx = t.dataset.fld !== undefined ? Number(t.dataset.fld) : null;
    if (!rules[rIdx]) return;

    if (fIdx === null && t.dataset.k) {
      const k = t.dataset.k;
      rules[rIdx][k] = t.type === 'checkbox' ? t.checked : t.value;
      setDirty(true);
      if (shouldRerender && k === 'enabled') renderRules();
    } else if (fIdx !== null && fldIdx !== null && t.dataset.mk) {
      const mkey = t.dataset.mk;
      const flt = rules[rIdx].filters[fIdx];
      if (!flt || !Array.isArray(flt.fields) || !flt.fields[fldIdx]) return;
      flt.fields[fldIdx][mkey] = t.value;
      setDirty(true);
      if (shouldRerender && mkey === 'attribute') renderRules();
    } else if (fIdx !== null && t.dataset.fk) {
      const key = t.dataset.fk;
      rules[rIdx].filters[fIdx][key] =
        t.type === 'checkbox' ? t.checked : key === 'settleDelayMs' ? Number(t.value) || 700 : t.value;
      setDirty(true);
      if (shouldRerender && (key === 'strategy' || key === 'enabled')) renderRules();
    } else if (fIdx !== null && t.dataset.wk) {
      const wkey = t.dataset.wk;
      const flt = rules[rIdx].filters[fIdx];
      if (!flt.webhook) flt.webhook = defaultWebhook();
      flt.webhook[wkey] = t.type === 'checkbox' ? t.checked : t.value;
      setDirty(true);
      if (shouldRerender && (wkey === 'enabled' || wkey === 'payloadMode')) renderRules();
    }
  }

  container.querySelectorAll('input:not([type="checkbox"]):not([type="file"]), textarea').forEach((el) => {
    el.addEventListener('input', (e) => applyFieldUpdate(e.target, false));
  });

  container.querySelectorAll('input[type="checkbox"], select').forEach((el) => {
    el.addEventListener('change', (e) => applyFieldUpdate(e.target, true));
  });

  container.querySelectorAll('input[type="file"][data-act="import-flt"]').forEach((input) => {
    input.addEventListener('change', async (e) => {
      const rIdx = Number(e.target.dataset.r);
      const file = e.target.files && e.target.files[0];
      e.target.value = '';
      if (!file) return;
      await handleImportFiltersIntoUrl(rIdx, file);
    });
  });

  container.querySelectorAll('button[data-act]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const rIdx = Number(btn.dataset.r);
      const act = btn.dataset.act;
      if (act === 'del-url') {
        rules.splice(rIdx, 1);
        setDirty(true);
        renderRules();
      } else if (act === 'add-flt') {
        rules[rIdx].filters.push(normalizeFilter({ name: 'New Filter' }, true));
        setDirty(true);
        renderRules();
      } else if (act === 'dup-flt') {
        const src = rules[rIdx].filters[Number(btn.dataset.f)];
        if (src) {
          const clone = normalizeFilter(JSON.parse(JSON.stringify(src)), true);
          clone.name = (src.name || 'Filter') + ' (copy)';
          rules[rIdx].filters.splice(Number(btn.dataset.f) + 1, 0, clone);
          setDirty(true);
          renderRules();
        }
      } else if (act === 'del-flt') {
        rules[rIdx].filters.splice(Number(btn.dataset.f), 1);
        setDirty(true);
        renderRules();
      } else if (act === 'add-fld') {
        const flt = rules[rIdx].filters[Number(btn.dataset.f)];
        if (!Array.isArray(flt.fields)) flt.fields = [];
        flt.fields.push(
          normalizeField({ column: 'field_' + (flt.fields.length + 1), selector: '', attribute: 'text', scope: 'row' }, flt.fields.length)
        );
        setDirty(true);
        renderRules();
      } else if (act === 'del-fld') {
        const flt = rules[rIdx].filters[Number(btn.dataset.f)];
        if (flt && Array.isArray(flt.fields)) {
          flt.fields.splice(Number(btn.dataset.fld), 1);
          setDirty(true);
          renderRules();
        }
      } else if (act === 'export-url') {
        const includeTokens = shouldIncludeTokensOnExport();
        downloadJson(
          {
            schemaVersion: 1,
            exportedAt: new Date().toISOString(),
            scope: 'single-url',
            urls: prepareRulesForExport([rules[rIdx]], includeTokens),
          },
          'pagerelay-url-' + slug(rules[rIdx].name) + '.json'
        );
        showNotice(
          'Exported "' + rules[rIdx].name + '"' + (includeTokens ? ' (with API tokens).' : ' (API tokens omitted).')
        );
      } else if (act === 'export-flt') {
        const fIdx = Number(btn.dataset.f);
        const flt = rules[rIdx].filters[fIdx];
        if (!flt) return;
        const includeTokens = shouldIncludeTokensOnExport();
        downloadJson(
          {
            schemaVersion: 1,
            exportedAt: new Date().toISOString(),
            scope: 'single-filter',
            filter: prepareFilterForExport(flt, includeTokens),
          },
          'pagerelay-filter-' + slug(flt.name) + '.json'
        );
        showNotice(
          'Exported filter "' + flt.name + '"' + (includeTokens ? ' (with API token).' : ' (API token omitted).')
        );
      }
    });
  });
}

function extractFiltersFromParsed(parsed) {
  if (!parsed) return [];
  if (Array.isArray(parsed)) {
    const fromUrls = [];
    const direct = [];
    for (const item of parsed) {
      if (item && typeof item === 'object' && Array.isArray(item.filters) && typeof item.urlPattern === 'string') {
        fromUrls.push(...item.filters);
      } else if (item && typeof item === 'object' && (item.strategy || item.rowSelector || item.fields || item.outputFormat || item.name)) {
        direct.push(item);
      }
    }
    return fromUrls.length > 0 ? fromUrls : direct;
  }
  if (typeof parsed === 'object') {
    if (parsed.filter && typeof parsed.filter === 'object') return [parsed.filter];
    if (Array.isArray(parsed.filters)) return parsed.filters;
    if (Array.isArray(parsed.urls)) {
      return parsed.urls.flatMap((u) => (u && Array.isArray(u.filters) ? u.filters : []));
    }
    if (parsed.strategy || parsed.rowSelector || parsed.fields || parsed.outputFormat) {
      return [parsed];
    }
  }
  return [];
}

async function handleImportFiltersIntoUrl(rIdx, file) {
  if (!rules[rIdx]) return;
  try {
    const parsed = JSON.parse(await file.text());
    const rawFilters = extractFiltersFromParsed(parsed).filter((f) => f && typeof f === 'object');
    if (rawFilters.length === 0) {
      showNotice('No valid filters found in JSON file.', true);
      return;
    }
    const normalized = preserveExistingFilterTokens(
      rawFilters.map((f) => normalizeFilter(f, true)),
      rules[rIdx].filters
    );
    rules[rIdx].filters = [...(rules[rIdx].filters || []), ...normalized];
    setDirty(true);
    renderRules();
    showNotice(
      'Imported ' + normalized.length + ' filter(s) into "' + rules[rIdx].name + '". Click Save Rules to apply.'
    );
  } catch (err) {
    showNotice('Could not parse filter JSON: ' + ((err && err.message) || 'Invalid JSON.'), true);
  }
}

async function handleImport(file, replace) {
  if (!file) return;
  try {
    const parsed = JSON.parse(await file.text());
    const incomingUrls = Array.isArray(parsed)
      ? parsed
      : Array.isArray(parsed && parsed.urls)
        ? parsed.urls
        : parsed && typeof parsed.urlPattern === 'string'
          ? [parsed]
          : [];
    const validUrls = incomingUrls.filter((u) => u && typeof u.urlPattern === 'string' && u.urlPattern.trim());

    if (validUrls.length > 0) {
      const normalized = preserveExistingTokens(
        validUrls.map((u) => normalizeRule(u, true)),
        rules
      );
      rules = replace ? normalized : [...rules, ...normalized];
      setDirty(true);
      renderRules();
      showNotice(
        (replace ? 'Replaced with ' : 'Imported ') + normalized.length + ' URL rule(s). Click Save Rules to apply.'
      );
      return;
    }

    // Fallback: accept single-filter or filter-array JSON files from top toolbar too
    const rawFilters = extractFiltersFromParsed(parsed).filter((f) => f && typeof f === 'object');
    if (rawFilters.length > 0) {
      if (rules.length === 0) {
        rules.push(normalizeRule({ name: 'Imported Site', urlPattern: 'https://example.com/*', filters: [] }, true));
      }
      const target = rules[0];
      const normalized = preserveExistingFilterTokens(
        rawFilters.map((f) => normalizeFilter(f, true)),
        target.filters
      );
      target.filters = replace ? normalized : [...(target.filters || []), ...normalized];
      setDirty(true);
      renderRules();
      showNotice(
        (replace ? 'Replaced filters on ' : 'Imported ' + normalized.length + ' filter(s) into ') +
          '"' + target.name + '". Click Save Rules to apply.'
      );
      return;
    }

    showNotice('No valid URL rules or filters found in JSON file.', true);
  } catch (err) {
    showNotice('Could not parse JSON file: ' + ((err && err.message) || 'Invalid JSON.'), true);
  }
}

async function hydrate() {
  try {
    const data = await ext.storage.local.get(['pagerelayRules', 'pagerelayGlobals']);
    const loadedRules = Array.isArray(data.pagerelayRules)
      ? data.pagerelayRules
      : JSON.parse(JSON.stringify(DEFAULT_RULES));
    rules = loadedRules.map((r) => normalizeRule(r, false));
    const g = { ...DEFAULT_GLOBALS, ...(data.pagerelayGlobals || {}) };
    document.getElementById('zipFilenameTemplate').value = g.zipFilenameTemplate;
    document.getElementById('maxSessionRows').value = g.maxSessionRows;
    document.getElementById('minCaptureIntervalMs').value = g.minCaptureIntervalMs;
    document.getElementById('clearOnBrowserRestart').checked = Boolean(g.clearOnBrowserRestart);
    document.getElementById('googleSheetsEnabled').checked = Boolean(g.googleSheetsEnabled);
    document.getElementById('googleSheetsWebhookUrl').value = g.googleSheetsWebhookUrl || '';
    setDirty(false);
    renderRules();
  } catch (err) {
    showNotice('Could not load saved rules: ' + ((err && err.message) || String(err)), true);
  }
}

['zipFilenameTemplate', 'maxSessionRows', 'minCaptureIntervalMs', 'googleSheetsWebhookUrl'].forEach((id) => {
  document.getElementById(id).addEventListener('input', () => setDirty(true));
});
['clearOnBrowserRestart', 'googleSheetsEnabled'].forEach((id) => {
  document.getElementById(id).addEventListener('change', () => setDirty(true));
});

document.getElementById('add-url').addEventListener('click', () => {
  rules.push(normalizeRule({ name: 'New Site', urlPattern: 'https://example.com/*', filters: [{ name: 'Main Data' }] }, true));
  setDirty(true);
  renderRules();
});

document.getElementById('export-all').addEventListener('click', () => {
  const includeTokens = shouldIncludeTokensOnExport();
  downloadJson(
    {
      schemaVersion: 1,
      exportedAt: new Date().toISOString(),
      scope: 'all',
      urls: prepareRulesForExport(rules, includeTokens),
    },
    'pagerelay-rules-all.json'
  );
  showNotice(
    'Exported ' + rules.length + ' URL rule(s)' + (includeTokens ? ' (with API tokens).' : ' (API tokens omitted).')
  );
});

document.getElementById('import-merge').addEventListener('change', (e) => {
  handleImport(e.target.files[0], false);
  e.target.value = '';
});
document.getElementById('import-replace').addEventListener('change', (e) => {
  handleImport(e.target.files[0], true);
  e.target.value = '';
});

document.getElementById('reset-defaults').addEventListener('click', () => {
  const btn = document.getElementById('reset-defaults');
  if (!btn.classList.contains('confirming')) {
    btn.classList.add('confirming');
    btn.textContent = 'Confirm Reset?';
    if (resetConfirmTimer) clearTimeout(resetConfirmTimer);
    resetConfirmTimer = setTimeout(() => {
      btn.classList.remove('confirming');
      btn.textContent = 'Reset Defaults';
    }, 4000);
    return;
  }
  if (resetConfirmTimer) clearTimeout(resetConfirmTimer);
  btn.classList.remove('confirming');
  btn.textContent = 'Reset Defaults';
  rules = JSON.parse(JSON.stringify(DEFAULT_RULES)).map((r) => normalizeRule(r, false));
  document.getElementById('zipFilenameTemplate').value = DEFAULT_GLOBALS.zipFilenameTemplate;
  document.getElementById('maxSessionRows').value = DEFAULT_GLOBALS.maxSessionRows;
  document.getElementById('minCaptureIntervalMs').value = DEFAULT_GLOBALS.minCaptureIntervalMs;
  document.getElementById('clearOnBrowserRestart').checked = Boolean(DEFAULT_GLOBALS.clearOnBrowserRestart);
  document.getElementById('googleSheetsEnabled').checked = Boolean(DEFAULT_GLOBALS.googleSheetsEnabled);
  document.getElementById('googleSheetsWebhookUrl').value = DEFAULT_GLOBALS.googleSheetsWebhookUrl || '';
  setDirty(true);
  renderRules();
  showNotice('Loaded built-in defaults. Click Save Rules to overwrite stored settings.');
});

document.getElementById('save-all').addEventListener('click', async () => {
  const googleSheetsEnabled = document.getElementById('googleSheetsEnabled').checked;
  const googleSheetsWebhookUrl = document.getElementById('googleSheetsWebhookUrl').value.trim();

  if (googleSheetsEnabled) {
    if (!/^https:\\/\\//i.test(googleSheetsWebhookUrl)) {
      showNotice('Enter a valid https:// Google Sheets Web App URL before saving.', true);
      return;
    }
    if (/docs\\.google\\.com\\/spreadsheets/i.test(googleSheetsWebhookUrl)) {
      showNotice('Use the deployed Apps Script Web App URL (ending in /exec), not the spreadsheet link.', true);
      return;
    }
    if (/\\/dev(\\?|$)/i.test(googleSheetsWebhookUrl)) {
      showNotice('Use the production /exec Web App URL instead of /dev.', true);
      return;
    }
  }

  const tokenWarnings = [];
  for (const r of rules) {
    for (const f of r.filters || []) {
      if (f.webhook && f.webhook.enabled) {
        const fname = f.name || 'Filter';
        const wurl = String(f.webhook.url || '').trim();
        let parsed = null;
        try {
          parsed = new URL(wurl);
        } catch (_) {}
        if (!parsed || parsed.protocol !== 'https:') {
          showNotice('Filter "' + fname + '": Enter a valid https:// Webhook URL before saving.', true);
          return;
        }
        const authType = f.webhook.authType || 'bearer';
        if (authType === 'header') {
          const hname = String(f.webhook.authHeaderName || '').trim();
          if (!/^[!#$%&'*+\\-.^_\\x60|~0-9A-Za-z]+$/.test(hname)) {
            showNotice('Filter "' + fname + '": Enter a valid auth header name (e.g. X-API-Key).', true);
            return;
          }
        }
        if (authType !== 'none' && !String(f.webhook.authToken || '').trim()) {
          tokenWarnings.push(fname);
        }
        const headerLines = String(f.webhook.customHeaders || '').split(/\\r?\\n/);
        for (let i = 0; i < headerLines.length; i += 1) {
          const line = headerLines[i].trim();
          if (!line) continue;
          const idx = line.indexOf(':');
          if (idx <= 0 || !line.slice(idx + 1).trim()) {
            showNotice('Filter "' + fname + '": Invalid extra header on line ' + (i + 1) + '. Use "Header: value".', true);
            return;
          }
          if (!/^[!#$%&'*+\\-.^_\\x60|~0-9A-Za-z]+$/.test(line.slice(0, idx).trim())) {
            showNotice('Filter "' + fname + '": Invalid extra header name on line ' + (i + 1) + '.', true);
            return;
          }
        }
      }
    }
  }

  const pagerelayGlobals = {
    zipFilenameTemplate: document.getElementById('zipFilenameTemplate').value.trim() || 'pagerelay-{{date}}-{{rows}}-rows.zip',
    maxSessionRows: Math.max(100, Number(document.getElementById('maxSessionRows').value) || 25000),
    minCaptureIntervalMs: Math.max(300, Number(document.getElementById('minCaptureIntervalMs').value) || 1500),
    clearOnBrowserRestart: document.getElementById('clearOnBrowserRestart').checked,
    googleSheetsEnabled,
    googleSheetsWebhookUrl,
  };
  try {
    await ext.storage.local.set({
      pagerelayRules: rules,
      pagerelayGlobals,
      pagerelayRulesCustomized: true,
      pagerelayGlobalsCustomized: true,
    });
    setDirty(false);
    if (tokenWarnings.length > 0) {
      showNotice(
        'Saved rules, but API token is empty for: ' + tokenWarnings.join(', ') + '. POST will fail until you add it.',
        true
      );
    } else {
      showNotice('Saved ' + rules.length + ' URL rule(s) and settings. Changes apply immediately and persist across updates.');
    }
  } catch (err) {
    showNotice('Failed to save settings: ' + ((err && err.message) || String(err)), true);
  }
});

hydrate();
`;
}

function generateAppsScriptCode(): string {
  return `/**
 * PageRelay Google Sheets Receiver (Google Apps Script)
 *
 * Setup:
 * 1. Open your target Google Sheet.
 * 2. Go to Extensions -> Apps Script.
 * 3. Replace the editor contents with this file and click Save.
 * 4. Click Deploy -> New deployment -> Web app:
 *    - Execute as: Me
 *    - Who has access: Anyone
 * 5. Copy the Web app URL (ends in /exec) and paste it into PageRelay's
 *    Configure screen or the extension's Rules (Settings) page.
 *
 * Each filter overwrites its own sheet tab using clearContents() + setValues()
 * so tab IDs and referencing formulas in other sheets remain intact and recalculate.
 */

function sanitizeTabName_(raw, fallback) {
  var cleaned = String(raw || '')
    .replace(/[\\[\\]\\*\\/\\\\\\?\\:]/g, ' ')
    .replace(/\\s+/g, ' ')
    .trim()
    .slice(0, 100);
  return cleaned || fallback || 'Sheet1';
}

function jsonResponse_(obj) {
  return ContentService
    .createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}

function doGet() {
  return jsonResponse_({ ok: true, service: 'PageRelay Sheets Receiver' });
}

function doPost(e) {
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(20000)) {
    return jsonResponse_({ ok: false, error: 'Spreadsheet is busy (lock timeout). Please try again.' });
  }
  try {
    var raw = (e && e.postData && e.postData.contents) ? e.postData.contents : '{}';
    var payload = JSON.parse(raw);
    if (!payload || !Array.isArray(payload.sheets)) {
      return jsonResponse_({ ok: false, error: 'Missing sheets array in payload.' });
    }

    var ss = SpreadsheetApp.getActiveSpreadsheet();
    if (!ss) {
      return jsonResponse_({ ok: false, error: 'No active spreadsheet found. Create this script inside your Google Sheet via Extensions -> Apps Script.' });
    }
    var updated = [];

    for (var i = 0; i < payload.sheets.length; i++) {
      var entry = payload.sheets[i] || {};
      var tabName = sanitizeTabName_(entry.sheetName, 'Sheet' + (i + 1));
      var columns = Array.isArray(entry.columns) ? entry.columns : [];
      var rows = Array.isArray(entry.rows) ? entry.rows : [];

      var sheet = ss.getSheetByName(tabName);
      if (!sheet) {
        sheet = ss.insertSheet(tabName);
      }

      // Clear contents in place instead of deleting the tab so formulas referencing it never turn into #REF!
      sheet.clearContents();

      if (columns.length > 0) {
        var isIntCol = [];
        for (var ic = 0; ic < columns.length; ic++) {
          isIntCol.push({ saw: false, ok: true });
        }
        var values = [columns];
        for (var r = 0; r < rows.length; r++) {
          var sourceRow = Array.isArray(rows[r]) ? rows[r] : [];
          var normalized = [];
          for (var c = 0; c < columns.length; c++) {
            var rawCell = sourceRow[c];
            var strCell = (rawCell === null || rawCell === undefined) ? '' : String(rawCell).trim();
            if (/^-?\\d{1,3}(?:[.,]\\d{3})+$/.test(strCell)) {
              strCell = strCell.replace(/[.,]/g, '');
            } else if (/^-?\\d{1,3}(?:[\\s\\u00A0\\u202F]\\d{3})+$/.test(strCell)) {
              strCell = strCell.replace(/[\\s\\u00A0\\u202F]/g, '');
            }
            if (strCell !== '') {
              isIntCol[c].saw = true;
              if (/^-?\\d+$/.test(strCell)) {
                var numVal = Number(strCell);
                if (isFinite(numVal) && Math.abs(numVal) <= 9007199254740991) {
                  normalized.push(numVal);
                } else {
                  normalized.push(strCell);
                }
              } else {
                isIntCol[c].ok = false;
                normalized.push(strCell);
              }
            } else {
              normalized.push('');
            }
          }
          values.push(normalized);
        }
        sheet.getRange(1, 1, values.length, columns.length).setValues(values);
        if (rows.length > 0) {
          for (var fc = 0; fc < columns.length; fc++) {
            if (isIntCol[fc].saw && isIntCol[fc].ok) {
              sheet.getRange(2, fc + 1, rows.length, 1).setNumberFormat('0');
            }
          }
        }
      }

      updated.push({ sheetName: tabName, rows: rows.length, columns: columns.length });
    }

    // Force immediate recalculation of all sheets referencing the overwritten tabs
    SpreadsheetApp.flush();

    return jsonResponse_({ ok: true, updated: updated });
  } catch (err) {
    return jsonResponse_({ ok: false, error: err && err.message ? err.message : String(err) });
  } finally {
    lock.releaseLock();
  }
}
`;
}

function generateReadme(config: ExtensionConfig): string {
  const isFirefox = config.targetBrowser === 'firefox';
  const version = normalizeExtensionVersion(config.extensionVersion);
  const addonId = getEffectiveFirefoxAddonId(config);
  const dataCollection = getEffectiveFirefoxDataCollection(config);
  return `# ${config.extensionName || 'PageRelay Collector'} v${version} (${isFirefox ? 'Firefox' : 'Chrome'})

A strictly passive ${isFirefox ? 'Firefox 140+' : 'Chrome'} Manifest V3 extension that manages collection filters **by URL**, accumulates data continuously across multiple tabs, exports a grouped \`.zip\` archive, and optionally posts collected rows to Google Sheets or a user-configured JSON Webhook API.

## Privacy & Network Behavior

- Never scrolls pages, clicks buttons, or sends extra requests to scraped websites.
- \`interceptor.js\` only reads incoming JSON responses from requests the site already makes and forwards them to \`content.js\` with strict \`event.source === window\` and same-origin verification.
- Exports include **only your configured/scraped columns** (no source URL, domain, or capture timestamp metadata).
- Outbound POST only occurs when you configure Google Sheets or a filter Webhook API and explicitly click **Post to Google Sheet** / **Post to API Webhook** (or trigger it from the context menu).
- All JavaScript is plain, unminified, self-contained source with zero remote code execution and zero \`innerHTML\` assignments.
${
  isFirefox
    ? `- Declared Firefox \`data_collection_permissions.required\`: \`["${dataCollection}"]\`. If you later enable Google Sheets or a Webhook API inside the extension's Rules page, rebuild with \`websiteContent\` declared so the manifest matches actual behavior.`
    : ''
}

## ZIP Structure

\`\`\`
<url-name>/<filter-name>.csv     # or .tsv / .json / .jsonl depending on filter settings
<url-name>/<second-filter>.json
<other-url>/<filter-name>.tsv
summary.json
\`\`\`

## Optional: Post to Google Sheets

1. Open your Google Sheet and go to **Extensions → Apps Script**.
2. Replace the code with \`apps-script/Code.gs\` from this folder and save.
3. Click **Deploy → New deployment → Web app**, set **Execute as: Me** and **Who has access: Anyone**, then copy the \`/exec\` URL.
4. Open the extension's **Rules** (Settings) page, enable **Google Sheets POST**, paste the URL, and optionally set a **Sheet tab** name per filter.
5. Click **Post to Google Sheet** in the popup. Each filter overwrites its tab via \`clearContents()\` + \`setValues()\` + \`SpreadsheetApp.flush()\`, so formulas in other sheets recalculate without breaking references.

## Install in ${isFirefox ? 'Firefox (140+)' : 'Chrome'}

${
  isFirefox
    ? `### Temporary install (testing)
1. Unzip this folder somewhere convenient.
2. Open \`about:debugging#/runtime/this-firefox\` in Firefox.
3. Click **Load Temporary Add-on…** and select \`manifest.json\` inside the unzipped folder.

### Self-distributed signing via Mozilla (permanent install)
- Add-on ID (\`gecko.id\`): \`${addonId}\` (keep this identical across updates!)
- Version: \`${version}\` (increment before each new signing submission)
- Data collection: \`${dataCollection}\`

1. Optional local lint check inside the unzipped folder:
   \`\`\`bash
   npx web-ext lint --source-dir .
   \`\`\`
2. Upload this \`.zip\` at **https://addons.mozilla.org/developers/** → **Submit a New Add-on** → choose **On your own** (unlisted/self-distributed), *or* sign via CLI:
   \`\`\`bash
   npx web-ext sign --channel=unlisted --source-dir . --api-key "$AMO_JWT_ISSUER" --api-secret "$AMO_JWT_SECRET"
   \`\`\`
3. Download the signed \`.xpi\` file from Mozilla and drag/open it in Firefox to install permanently. No separate source-code archive is needed because all files are unminified.`
    : `1. Unzip this folder somewhere permanent.
2. Open \`chrome://extensions\` and enable **Developer mode**.
3. Click **Load unpacked** and select the unzipped folder.`
}

## Export & Import Filter Settings

Open the extension's **Rules** page (Settings) to add URLs, attach multiple filters per URL, choose each filter's output format (\`CSV\`, \`TSV\`, \`JSON\`, \`JSONL\`), configure optional Webhook API POSTs, export a single URL or all URLs as JSON (secrets omitted), or import rule bundles (merge or replace).
`;
}

export function generateExtensionFiles(config: ExtensionConfig): GeneratedFile[] {
  return [
    {
      path: 'manifest.json',
      label: 'manifest.json',
      language: 'json',
      description:
        config.targetBrowser === 'firefox'
          ? 'Firefox 140+ Manifest V3 config with gecko ID, data_collection_permissions, and minimal permissions.'
          : 'Chrome Manifest V3 config using background.service_worker and minimal host permissions.',
      content: generateManifest(config),
    },
    {
      path: 'interceptor.js',
      label: 'interceptor.js',
      language: 'javascript',
      description: 'Read-only MAIN-world Fetch & XHR response observer.',
      content: generateInterceptorJs(),
    },
    {
      path: 'content.js',
      label: 'content.js',
      language: 'javascript',
      description: 'Matches active URL rules and runs every enabled filter passively via MutationObserver.',
      content: generateContentJs(config),
    },
    {
      path: 'background.js',
      label: 'background.js',
      language: 'javascript',
      description: 'Serialized session store, clean column-only formatter, ZIP exporter, and Google Sheets POST.',
      content: generateBackgroundJs(config),
    },
    {
      path: 'popup.html',
      label: 'popup.html',
      language: 'html',
      description: 'Toolbar popup displaying accumulated rows grouped by URL and filter.',
      content: generatePopupHtml(config),
    },
    {
      path: 'popup.css',
      label: 'popup.css',
      language: 'css',
      description: 'Clean styling for the 360px popup.',
      content: generatePopupCss(),
    },
    {
      path: 'popup.js',
      label: 'popup.js',
      language: 'javascript',
      description: 'Popup controller for Pause/Resume, Download ZIP, Post to Google Sheet, and Clear Data.',
      content: generatePopupJs(),
    },
    {
      path: 'options.html',
      label: 'options.html',
      language: 'html',
      description: 'In-extension URL & Filter rules manager with Google Sheets settings and Export/Import.',
      content: generateOptionsHtml(),
    },
    {
      path: 'options.js',
      label: 'options.js',
      language: 'javascript',
      description: 'Handles editing, saving, exporting, and importing URL/filter rules and Sheets settings.',
      content: generateOptionsJs(config),
    },
    {
      path: 'apps-script/Code.gs',
      label: 'apps-script/Code.gs',
      language: 'javascript',
      description: 'Google Apps Script receiver that overwrites each filter tab in place and flushes formulas.',
      content: generateAppsScriptCode(),
    },
    {
      path: 'README.md',
      label: 'README.md',
      language: 'markdown',
      description: 'Install instructions, Google Sheets setup, ZIP grouping format, and rules import/export guide.',
      content: generateReadme(config),
    },
  ];
}

export function getExtensionZipFilename(config: ExtensionConfig): string {
  const suffix = config.targetBrowser === 'firefox' ? 'firefox' : 'chrome';
  return `${slugifyName(config.extensionName)}-${suffix}.zip`;
}
