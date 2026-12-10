/**
 * Umami web analytics (https://umami.is).
 *
 * The tracker script is loaded in index.html. Page views are tracked automatically by Umami
 * (it hooks into the History API used by vue-router). This module adds custom events:
 * - a global click listener for all buttons, links, form controls, downloads and outbound links
 * - `track()` for explicit events (AI chat, asset downloads, copy, search, ...)
 *
 * Elements can opt out of the generic click tracking with the attribute `data-analytics-ignore`.
 * Elements with Umami's own `data-umami-event` attribute are left to Umami.
 */

const MAX_STRING = 500; // Umami limit for string values in event data
const MAX_NAME = 50; // Umami limit for event names
const MAX_QUEUE = 100;

const queue = [];
let flushTimer = null;

function clean(value, max = MAX_STRING) {
  if (typeof value === 'string') {
    value = value.replace(/\s+/g, ' ').trim();
    return value.length > max ? value.slice(0, max - 1) + '…' : value;
  }
  return value;
}

function cleanData(data) {
  if (!data || typeof data !== 'object') {
    return undefined;
  }
  const result = {};
  for (const [key, value] of Object.entries(data)) {
    if (value === undefined || value === null || value === '') {
      continue;
    }
    if (typeof value === 'string') {
      result[key] = clean(value);
    }
    else if (typeof value === 'number' || typeof value === 'boolean') {
      result[key] = value;
    }
    else {
      try {
        result[key] = clean(JSON.stringify(value));
      } catch {
        // ignore values that can't be serialized
      }
    }
  }
  return result;
}

function umami() {
  return typeof window !== 'undefined' && window.umami && typeof window.umami.track === 'function' ? window.umami : null;
}

function flush() {
  const tracker = umami();
  if (!tracker) {
    if (!flushTimer && queue.length > 0) {
      flushTimer = setTimeout(() => {
        flushTimer = null;
        flush();
      }, 1000);
    }
    return;
  }
  while (queue.length > 0) {
    const [name, data] = queue.shift();
    try {
      tracker.track(name, data);
    } catch (error) {
      console.warn('Analytics: tracking failed', error);
    }
  }
}

/**
 * Track a custom event. Safe to call before the Umami script has loaded (events are queued)
 * and when analytics is blocked (events are dropped silently).
 *
 * @param {string} name Event name (max. 50 characters)
 * @param {Object} [data] Additional event data
 */
export function track(name, data = undefined) {
  if (typeof window === 'undefined' || !name) {
    return;
  }
  queue.push([clean(name, MAX_NAME), cleanData(data)]);
  if (queue.length > MAX_QUEUE) {
    queue.shift();
  }
  flush();
}

const CLICKABLE = [
  'a[href]',
  'button',
  '[role="button"]',
  '[role="tab"]',
  '[role="menuitem"]',
  '[role="option"]',
  'summary',
  'input[type="submit"]',
  'input[type="button"]',
  'input[type="reset"]',
  'input[type="checkbox"]',
  'input[type="radio"]',
  'label.btn',
  '.dropdown-item',
  '.page-link'
].join(',');

function labelOf(el) {
  const text = el.getAttribute('aria-label')
    || el.getAttribute('title')
    || el.getAttribute('data-bs-original-title')
    || (el.tagName === 'INPUT' ? (el.labels?.[0]?.textContent || el.value || el.name) : el.textContent)
    || el.querySelector?.('img[alt]')?.getAttribute('alt')
    || el.id
    || el.getAttribute('name');
  return clean(text || '', 100);
}

function areaOf(el) {
  const named = el.closest('.stac-agent, header, footer, nav, aside, .modal, .popover, .dropdown-menu, .map, .metadata, .assets, .links, .filter, .items, .catalogs, .sidebar, [id]:not(#stac-browser)');
  if (!named) {
    return undefined;
  }
  if (named.id) {
    return named.id;
  }
  const cls = Array.from(named.classList).find(c => !c.startsWith('b-') && !['show', 'fade', 'card', 'card-body'].includes(c));
  return cls || named.tagName.toLowerCase();
}

function parseUrl(href) {
  try {
    return new URL(href, window.location.href);
  } catch {
    return null;
  }
}

function onClick(event) {
  const target = event.target instanceof Element ? event.target : null;
  const el = target?.closest(CLICKABLE);
  if (!el || el.closest('[data-analytics-ignore], [data-umami-event]')) {
    return;
  }
  // Ignore programmatic clicks on hidden file inputs etc.
  if (el.tagName === 'INPUT' && el.type === 'file') {
    return;
  }

  const label = labelOf(el);
  const area = areaOf(el);
  const page = window.location.pathname + window.location.hash;

  if (el.tagName === 'A') {
    const href = el.getAttribute('href') || '';
    const url = parseUrl(href);
    if (el.hasAttribute('download')) {
      track('download', {
        file: el.getAttribute('download') || url?.pathname.split('/').pop(),
        url: url && !['blob:', 'data:'].includes(url.protocol) ? url.href : undefined,
        label, area, page
      });
      return;
    }
    if (url && /^https?:$/.test(url.protocol) && url.origin !== window.location.origin) {
      track('outbound-link', { url: url.href, domain: url.hostname, label, area, page });
      return;
    }
    if (url && url.protocol === 'mailto:') {
      track('mailto-link', { label, area, page });
      return;
    }
    // Links that are styled as buttons are reported as buttons
    if (!el.classList.contains('btn') && el.getAttribute('role') !== 'button') {
      track('link-click', { label, url: url ? url.pathname + url.search + url.hash : href, area, page });
      return;
    }
  }

  if (el.tagName === 'INPUT' && (el.type === 'checkbox' || el.type === 'radio')) {
    track('toggle', { label, checked: el.checked, area, page });
    return;
  }

  track('button-click', { label, area, page });
}

let installed = false;

/**
 * Installs the global click tracking. Call once on startup.
 */
export function installAnalytics() {
  if (installed || typeof document === 'undefined') {
    return;
  }
  installed = true;
  // Capture phase, so that clicks are also tracked if a handler stops propagation
  document.addEventListener('click', onClick, { capture: true, passive: true });
}

export default { track, installAnalytics };
