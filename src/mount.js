import { encodeCode } from './encode.js';
import { ensureResourceHints } from './hints.js';
import { highlightPrePython, highlightPython } from './highlight.js';
import { classifyFence, looksLikePython, parseInfoString, parseModelBlock } from './parse.js';
import {
  buildParams,
  buildViewerUrl,
  normalizeConstraints,
  parseShowCode,
  resolveBase,
  resolveModelUrls,
  resolveSheetUrls,
} from './url.js';
import { copyText, cssSize, normalizeKey, resolveUrl, splitList, toBool } from './util.js';
import { prefetchModelAssets, preloadViewerAssets } from './preload.js';
import { createCodeEditor, ensurePuiStyles } from './editor.js';
import { getWorkerRuntime } from './worker-runtime.js';
import { getCachedResult, putCachedResult } from './result-cache.js';
import { defaultValues, normalizeValues, parseParameters, standalonePartPy, withParameters } from './parameters.js';

const PROCESSED = 'data-yacv-processed';

/** @type {WeakMap<Element, EmbedContext>} */
const stageContexts = new WeakMap();
/** @type {Set<Element>} */
const observedStages = new Set();
/** @type {IntersectionObserver | null} */
let observer = null;
/** @type {IntersectionObserver | null} */
let unloadObserver = null;
/** @type {Set<Element>} */
const unloadObservedStages = new Set();

/** Embeds waiting for a load slot. */
/** @type {EmbedContext[]} */
const loadQueue = [];
/** @type {Set<EmbedContext>} */
const activeContexts = new Set();
/** @type {Set<EmbedContext>} */
const liveContexts = new Set();
let activeLoads = 0;
let liveActive = 0;
let maxConcurrent = 2;
let maxLiveConcurrent = 2;

/** @type {Map<string, Promise<string>>} */
const fetchCache = new Map();

const ICONS = {
  code: 'M14.6,16.6L19.2,12L14.6,7.4L16,6L22,12L16,18L14.6,16.6M9.4,16.6L4.8,12L9.4,7.4L8,6L2,12L8,18L9.4,16.6Z',
  open: 'M14,3V5H17.59L7.76,14.83L9.17,16.24L19,6.41V10H21V3M19,19H5V5H12V3H5C3.89,3 3,3.9 3,5V19A2,2 0 0,0 5,21H19A2,2 0 0,0 21,19V12H19V19Z',
  play: 'M8,5.14V19.14L19,12.14L8,5.14Z',
  reload:
    'M17.65,6.35C16.2,4.9 14.21,4 12,4A8,8 0 0,0 4,12A8,8 0 0,0 12,20C15.73,20 18.84,17.45 19.73,14H17.65C16.83,16.33 14.61,18 12,18A6,6 0 0,1 6,12A6,6 0 0,1 12,6C13.66,6 15.14,6.69 16.22,7.78L13,11H20V4L17.65,6.35Z',
  fullscreen:
    'M5,5H10V7H7V10H5V5M14,5H19V10H17V7H14V5M5,14H7V17H10V19H5V14M17,14H19V19H14V17H17V14Z',
};

/**
 * Upgrades every not-yet-processed yacv block inside the docsify content area.
 *
 * @param {object} vm Docsify instance.
 * @param {import('./options.js').ResolvedOptions} options
 * @returns {void}
 */
export function mountAll(vm, options) {
  if (typeof document === 'undefined') return;
  if (fullscreenCtx && !fullscreenCtx.container.isConnected) closeFullscreen(fullscreenCtx);
  const root = document.querySelector('.markdown-section');
  if (!root) return;
  maxConcurrent = Math.max(1, Math.floor(options.maxConcurrent || 2));
  maxLiveConcurrent = Math.max(1, Math.floor(options.maxLiveConcurrent || 2));
  pruneObserver();
  pumpQueue();

  for (const pre of Array.from(root.querySelectorAll(`pre[data-lang]:not([${PROCESSED}])`))) {
    try {
      prepareFence(pre, vm, options);
    } catch (err) {
      pre.setAttribute(PROCESSED, '');
      // eslint-disable-next-line no-console
      console.error('[docsify-yacv] Failed to set up code block:', err);
    }
  }

  for (const tag of Array.from(root.querySelectorAll(`yacv:not([${PROCESSED}])`))) {
    try {
      prepareTag(tag, vm, options);
    } catch (err) {
      tag.setAttribute(PROCESSED, '');
      // eslint-disable-next-line no-console
      console.error('[docsify-yacv] Failed to set up <yacv> element:', err);
    }
  }
}

/**
 * @param {HTMLPreElement} pre
 * @param {object} vm
 * @param {import('./options.js').ResolvedOptions} options
 */
function prepareFence(pre, vm, options) {
  const { lang, attrs } = parseInfoString(pre.getAttribute('data-lang') || '');
  const kind = classifyFence(lang, attrs);
  if (!kind) return;
  pre.setAttribute(PROCESSED, '');

  // The fence info string is shown by docsify in the top-right corner; keep
  // only the (useful) language part.
  pre.setAttribute('data-lang', kind === 'model' ? 'yacv' : lang || 'build123d');

  const text = pre.textContent || '';
  let code = null;
  let codeUrl = null;
  let models = [];

  if (kind === 'code') {
    code = text.trim() ? text : null;
    codeUrl = stringAttr(attrs.codesrc) || null;
  } else if (looksLikePython(text)) {
    // A plain ```yacv block with Python in it is treated as live code.
    code = text;
  } else {
    const parsed = parseModelBlock(text);
    models = parsed.models;
    codeUrl = parsed.codeFiles[0] || null;
    if (parsed.codeFiles.length > 1) {
      // eslint-disable-next-line no-console
      console.warn(
        '[docsify-yacv] A yacv block can reference at most one Python file; ignoring:',
        parsed.codeFiles.slice(1),
      );
    }
  }

  ensureResourceHints(options.viewer, false);

  const inlineCode = !!(code && code.trim());
  if (inlineCode) highlightPrePython(pre, code);
  const explicitShow = parseShowCode(attrs.code);

  const wrap = el('div', 'yacv-code');
  pre.replaceWith(wrap);
  wrap.appendChild(pre);

  const ctx = createEmbed(
    {
      attrs,
      code,
      codeUrl,
      models,
      kind: 'fence',
      showCode: explicitShow == null ? inlineCode : explicitShow,
    },
    vm,
    options,
  );

  if (inlineCode) {
    ctx.codeWrap = wrap;
    addCopyButton(wrap, () => ctx.editedCode ?? code);
    addEditButton(wrap, ctx);
  } else {
    // The block only lists asset paths: not useful reading material.
    wrap.hidden = true;
  }

  wrap.after(ctx.container);
  if (inlineCode) mountCodeToggle(ctx);
  finishSetup(ctx);
}

/**
 * @param {Element} tag a `<yacv>` element
 * @param {object} vm
 * @param {import('./options.js').ResolvedOptions} options
 */
function prepareTag(tag, vm, options) {
  tag.setAttribute(PROCESSED, '');
  const attrs = elementAttrs(tag);

  const scripts = Array.from(tag.querySelectorAll('script')).filter(script => {
    const type = (script.getAttribute('type') || '').toLowerCase();
    return type === 'text/x-python' || type === 'text/x-build123d' || script.hasAttribute('data-yacv-code');
  });
  const inlineCode = scripts
    .map(script => script.textContent || '')
    .join('\n\n')
    .trim();

  let codeUrl = stringAttr(attrs.codesrc) || null;
  const models = splitList(attrs.models);
  const src = stringAttr(attrs.src);
  if (src) {
    if (/\.(?:py|py\.gz)(?:[?#].*)?$/i.test(src)) codeUrl = codeUrl || src;
    else models.push(src);
  }

  scripts.forEach(script => script.remove());

  ensureResourceHints(options.viewer, false);

  const hasInline = !!inlineCode;
  const explicitShow = parseShowCode(attrs.code);
  const ctx = createEmbed(
    {
      attrs: without(attrs, ['src', 'models', 'codesrc']),
      code: hasInline ? inlineCode : null,
      codeUrl,
      models,
      kind: 'tag',
      showCode: explicitShow == null ? hasInline : explicitShow,
      id: stringAttr(attrs.id),
      className: stringAttr(attrs.class),
    },
    vm,
    options,
  );

  const parent = tag.parentElement;
  if (parent && parent.tagName === 'P' && parent.children.length === 1 && !(parent.textContent || '').trim()) {
    parent.replaceWith(ctx.container);
  } else {
    tag.replaceWith(ctx.container);
  }

  if (hasInline) {
    createCodePanel(ctx, inlineCode);
    mountCodeToggle(ctx);
  }
  finishSetup(ctx);
}

/**
 * @param {string} url
 * @returns {boolean}
 */
function sameOrigin(url) {
  try {
    return new URL(url, document.baseURI).origin === window.location.origin;
  } catch {
    return false;
  }
}

/**
 * @param {Object} spec
 * @param {Record<string, any>} spec.attrs
 * @param {string | null} spec.code
 * @param {string | null} spec.codeUrl
 * @param {string[]} spec.models
 * @param {'fence'|'tag'} spec.kind
 * @param {boolean} spec.showCode
 * @param {string} [spec.id]
 * @param {string} [spec.className]
 * @param {object} vm
 * @param {import('./options.js').ResolvedOptions} options
 * @returns {EmbedContext}
 */
function createEmbed(spec, vm, options) {
  const attrs = spec.attrs || {};
  const base = resolveBase(options, vm);
  const height = cssSize(pick(attrs, 'height') ?? options.height, '480px');
  const title = stringAttr(pick(attrs, 'title')) || options.title || '';
  const poster = stringAttr(pick(attrs, 'poster')) || options.poster || '';
  const viewer = stringAttr(pick(attrs, 'viewer')) || options.viewer;
  if (options.preloadViewer !== false) {
    preloadViewerAssets(viewer, typeof base === 'function' ? base(viewer) : base);
  }
  const openViewer = stringAttr(pick(attrs, 'openviewer')) || options.openViewer || viewer;
  const version =
    stringAttr(pick(attrs, 'version', 'b3dversion', 'pgversion', 'pg_version')) || options.version;
  const modelCount =
    spec.models.length +
    splitList(pick(attrs, 'models')).length +
    splitList(pick(attrs, 'src')).length +
    splitList(pick(attrs, 'preview')).length +
    splitList(pick(attrs, 'preload')).length;
  const sheets = resolveSheetUrls({ attrs, base });
  const autoLoad = pick(attrs, 'autoload') === undefined ? options.autoLoad : toBool(pick(attrs, 'autoload'), options.autoLoad);
  const cache = pick(attrs, 'cache') === undefined ? options.cache : toBool(pick(attrs, 'cache'), options.cache);
  const editable =
    pick(attrs, 'editable', 'liveedit', 'editcode') === undefined
      ? options.liveEdit !== false
      : toBool(pick(attrs, 'editable', 'liveedit', 'editcode'), options.liveEdit !== false);
  const autorun =
    pick(attrs, 'autorun', 'runonchange') === undefined
      ? options.autorun === true
      : toBool(pick(attrs, 'autorun', 'runonchange'), options.autorun === true);
  const puiCssPick = pick(attrs, 'puicss');
  const puiCss =
    puiCssPick === undefined
      ? options.puiCss || ''
      : toBool(puiCssPick, true)
        ? stringAttr(puiCssPick) || ''
        : '';
  const runtimeMode = stringAttr(pick(attrs, 'runtime')) || options.runtime;
  const workerUrl = stringAttr(pick(attrs, 'worker', 'workerurl')) || options.workerUrl;
  const sameOriginViewer = sameOrigin(viewer);
  const workerMode = runtimeMode === 'worker' && !!workerUrl;
  if (runtimeMode === 'worker' && !workerUrl) {
    // eslint-disable-next-line no-console
    console.warn('[docsify-yacv] runtime=worker requires workerUrl; using the per-viewer runtime.');
  }
  // Each distinct version/debug/constraints combination gets one shared
  // interpreter; embeds with identical settings reuse it.
  const workerSettings = {
    version,
    debug: toBool(pick(attrs, 'debug', 'pgdebug', 'pg_debug') ?? options.debug),
    constraints: normalizeConstraints(
      pick(attrs, 'constraints', 'pgconstraints', 'pg_constraints') ?? options.constraints,
    ),
  };
  const lazy = pick(attrs, 'lazy') === undefined ? options.lazy : toBool(pick(attrs, 'lazy'), options.lazy);
  const chrome = pick(attrs, 'chrome') === undefined ? options.chrome : toBool(pick(attrs, 'chrome'), options.chrome);

  const container = el('div', 'yacv-embed');
  container.setAttribute('data-yacv', '');
  if (spec.id) container.id = spec.id;
  if (spec.className) container.classList.add(...spec.className.split(/\s+/).filter(Boolean));

  const toolbar = el('div', 'yacv-toolbar');
  const titleEl = el('span', 'yacv-title');
  if (title) titleEl.textContent = title;
  else titleEl.hidden = true;
  toolbar.appendChild(titleEl);

  const hasCode = !!(spec.code && spec.code.trim()) || !!spec.codeUrl;
  const badge = el('span', 'yacv-badge');
  if (hasCode) {
    badge.textContent = `build123d · ${version}`;
  } else if (modelCount > 1) {
    badge.textContent = `${modelCount} models`;
  } else {
    badge.hidden = true;
  }
  toolbar.appendChild(badge);

  const workerStatus = el('span', 'yacv-worker-status');
  if (workerMode) toolbar.appendChild(workerStatus);

  const actions = el('div', 'yacv-actions');
  toolbar.appendChild(actions);

  const stage = el('div', 'yacv-stage');
  if (height === 'auto') stage.setAttribute('data-aspect', 'true');
  else stage.style.height = height;

  const progressEl = el('div', 'yacv-progress');
  progressEl.hidden = true;
  progressEl.setAttribute('role', 'status');
  progressEl.setAttribute('aria-live', 'polite');
  const progressRow = el('div', 'yacv-progress-row');
  const progressSpinner = el('span', 'yacv-spinner');
  progressSpinner.setAttribute('aria-hidden', 'true');
  const progressLabel = el('span', 'yacv-progress-label');
  const progressElapsed = el('span', 'yacv-progress-elapsed');
  progressElapsed.setAttribute('aria-hidden', 'true');
  progressRow.append(progressSpinner, progressLabel, progressElapsed);
  const progressTrack = el('div', 'yacv-progress-track');
  progressTrack.setAttribute('role', 'progressbar');
  progressTrack.setAttribute('aria-valuemin', '0');
  progressTrack.setAttribute('aria-valuemax', '100');
  progressTrack.setAttribute('aria-label', 'Python progress');
  const progressFill = el('div', 'yacv-progress-fill');
  progressTrack.appendChild(progressFill);
  progressEl.append(progressRow, progressTrack);
  stage.appendChild(progressEl);

  container.appendChild(toolbar);
  container.appendChild(stage);

  /** @type {EmbedContext} */
  const ctx = {
    vm,
    options,
    attrs,
    base,
    viewer,
    openViewer,
    models: spec.models,
    container,
    toolbar,
    titleEl,
    actions,
    stage,
    state: 'idle',
    url: null,
    openUrl: null,
    iframe: null,
    loading: null,
    inlineCode: spec.code,
    codeUrl: spec.codeUrl,
    fetchedCode: null,
    codePromise: null,
    codeWrap: null,
    codeBtn: null,
    showCode: !!spec.showCode,
    placeholder: null,
    title,
    poster,
    posterEl: null,
    progressEl,
    progressTrack,
    progressFill,
    progressLabel,
    progressElapsed,
    progressTicker: null,
    progressStarted: 0,
    workerUnsubscribe: null,
    warmUnsubscribe: null,
    editable,
    autorun,
    puiCss,
    editedCode: spec.code && spec.code.trim() ? spec.code : null,
    originalCode: spec.code && spec.code.trim() ? spec.code : null,
    inlineEditor: null,
    inlinePane: null,
    inlineOpen: false,
    editRunButtons: [],
    fsEditor: null,
    fsPane: null,
    fsStatus: null,
    fsBtn: null,
    fullscreen: false,
    runningEdit: false,
    lastRunCode: null,
    autorunTimer: null,
    version,
    autoLoad,
    cache,
    lazy,
    chrome,
    workerMode,
    workerStatus: workerMode ? workerStatus : null,
    sameOriginViewer,
    workerUrl,
    workerSettings,
    workerModels: null,
    appliedWorkerNames: [],
    workerPromise: null,
    openNeedsCode: false,
    timer: null,
    queued: false,
    priority: false,
    startPromise: null,
    resolveStart: null,
    slotHeld: false,
    activeSlotId: null,
    slotSeq: 0,
    liveSlotHeld: false,
    liveTimer: null,
    pendingUnload: false,
    parameterSpecs: [],
    parameterValues: {},
    parameterPanel: null,
    parameterToggle: null,
    parameterSignature: '',
    parameterTimer: null,
    parameterBusy: false,
    sheets,
    sheetLayer: null,
    sheetIndex: 0,
    sheetScale: 1,
    sheetX: 0,
    sheetY: 0,
    sheetDrag: null,
  };

  // Models can also be provided through `models`, `preload` or `src` attrs.
  // `buildParams` collects those, so nothing to do here besides the badge.

  ctx.hasCode = hasCode;
  ctx.live = true;
  stageContexts.set(stage, ctx);
  if (spec.code && spec.code.trim()) setupParameters(ctx, spec.code);

  if (hasCode) addPartButton(ctx);
  if (sheets.length) addSheetButton(ctx);
  const openAttr = pick(attrs, 'open');
  if (chrome && options.openInNewTab && (openAttr === undefined || toBool(openAttr, true))) addOpenButton(ctx);
  if (hasCode) addReloadButton(ctx);
  addFullscreenButton(ctx);

  const hasBadge = hasCode || modelCount > 1;
  if (!chrome || (!title && !hasBadge && ctx.actions.childElementCount === 0)) {
    toolbar.hidden = true;
  }

  return ctx;
}

/**
 * Whether the embed has at least one static model (preview/src/models/...).
 *
 * @param {EmbedContext} ctx
 * @returns {boolean}
 */
function hasStaticModels(ctx) {
  if (ctx.models && ctx.models.length > 0) return true;
  return ['models', 'src', 'preview', 'preload'].some(key => splitList(ctx.attrs[key]).length > 0);
}

/**
 * Adds the poster image under the viewer. It is visible until the iframe loads.
 *
 * @param {EmbedContext} ctx
 */
function createPoster(ctx) {
  if (!ctx.poster || ctx.posterEl) return;
  const poster = el('img', 'yacv-poster');
  poster.src = resolveUrl(ctx.poster, ctx.base);
  poster.alt = ctx.title ? `${ctx.title} preview` : '3D model preview';
  poster.loading = 'eager';
  poster.addEventListener(
    'error',
    () => {
      poster.remove();
      ctx.posterEl = null;
      if (ctx.autoLoad === false) scheduleLoad(ctx, 'The preview loads when it becomes visible.');
    },
    { once: true },
  );
  ctx.posterEl = poster;
  ctx.stage.appendChild(poster);
}

/**
 * Starts lazy loading / immediate loading for a fresh embed.
 *
 * @param {EmbedContext} ctx
 */
function finishSetup(ctx) {
  observeUnload(ctx);
  createPoster(ctx);

  if (ctx.autoLoad === false) {
    // With a static preview we can show the model immediately and only boot
    // the Python sandbox when the reader asks for it.
    if (ctx.chrome && ctx.hasCode && hasStaticModels(ctx)) {
      ctx.live = false;
      addRunButton(ctx);

      if (ctx.poster) {
        // The poster is already visible; load the interactive viewer only on
        // intent (hover/tap/focus/click) or when Run is pressed.
        const load = () => enqueueLoad(ctx, true);
        ctx.container.addEventListener('pointerenter', load, { once: true });
        ctx.container.addEventListener('pointerdown', load, { once: true });
        ctx.container.addEventListener('focusin', load, { once: true });
        ctx.container.addEventListener('click', load, { once: true });
      } else {
        scheduleLoad(ctx, 'The preview loads when it becomes visible.');
      }

      if (ctx.workerMode && ctx.hasCode) {
        warmWorkerOnIntent(ctx);
        // The poster/preview is already visible; pre-boot shortly after so
        // the first Run does not wait for the whole sandbox.
        setTimeout(() => {
          if (
            ctx.workerMode &&
            ctx.live === false &&
            ctx.stage.isConnected &&
            !ctx.workerPromise &&
            !ctx.workerModels
          ) {
            warmWorker(ctx);
          }
        }, 1500);
      }
      return;
    }
    showPlaceholder(ctx, {
      text: 'The 3D viewer is not loaded yet.',
      button: { label: 'Load 3D viewer', onClick: () => enqueueLoad(ctx, true) },
    });
    return;
  }

  // Auto-load live embeds can warm the shared worker while the reader arrives.
  if (ctx.workerMode && ctx.hasCode) warmWorker(ctx);
  scheduleLoad(ctx, 'The 3D viewer loads when it becomes visible.');
}

/**
 * Creates the iframe now or when the embed approaches the viewport.
 *
 * @param {EmbedContext} ctx
 * @param {string} text Placeholder text while waiting for intersection.
 */
function scheduleLoad(ctx, text) {
  if (!ctx.lazy || typeof IntersectionObserver === 'undefined') {
    enqueueLoad(ctx);
    return;
  }
  if (!ctx.posterEl) showPlaceholder(ctx, { text });
  ensureObserver(ctx.options).observe(ctx.stage);
  observedStages.add(ctx.stage);
}

/**
 * @returns {IntersectionObserver}
 */
function ensureObserver(options) {
  if (observer) return observer;
  observer = new IntersectionObserver(
    entries => {
      for (const entry of entries) {
        if (!entry.isIntersecting) continue;
        observer.unobserve(entry.target);
        observedStages.delete(entry.target);
        const ctx = stageContexts.get(entry.target);
        if (ctx) enqueueLoad(ctx);
      }
    },
    { rootMargin: options.lazyMargin || '200px' },
  );
  return observer;
}

/**
 * @returns {IntersectionObserver}
 */
function ensureUnloadObserver(options) {
  if (unloadObserver) return unloadObserver;
  unloadObserver = new IntersectionObserver(
    entries => {
      for (const entry of entries) {
        if (entry.isIntersecting) continue;
        const ctx = stageContexts.get(entry.target);
        if (ctx) unload(ctx);
      }
    },
    { rootMargin: options.unloadMargin || '200% 0px' },
  );
  return unloadObserver;
}

/**
 * @param {EmbedContext} ctx
 * @returns {boolean}
 */
function shouldUnload(ctx) {
  if (ctx.options.unloadOffscreen === 'static') return !ctx.hasCode;
  return ctx.options.unloadOffscreen !== false;
}

/**
 * Starts unloading a far-away iframe once it becomes visible-independent.
 *
 * @param {EmbedContext} ctx
 */
function observeUnload(ctx) {
  if (!shouldUnload(ctx) || typeof IntersectionObserver === 'undefined') return;
  ensureUnloadObserver(ctx.options).observe(ctx.stage);
  unloadObservedStages.add(ctx.stage);
}

/**
 * Removes a far-offscreen iframe (and its Pyodide/GPU memory). It is re-created
 * when the embed approaches the viewport again.
 *
 * @param {EmbedContext} ctx
 */
function unload(ctx) {
  removeFromQueue(ctx);
  if (ctx.workerUnsubscribe) {
    ctx.workerUnsubscribe();
    ctx.workerUnsubscribe = null;
  }
  if (ctx.warmUnsubscribe) {
    ctx.warmUnsubscribe();
    ctx.warmUnsubscribe = null;
  }
  hideWorkerProgress(ctx);

  if (ctx.state === 'loading') {
    // `load()` is still building the URL; unload as soon as the iframe settles.
    ctx.pendingUnload = true;
    return;
  }
  if (!ctx.iframe) return;

  if (ctx.timer) clearTimeout(ctx.timer);
  ctx.timer = null;
  ctx.iframe.remove();
  ctx.iframe = null;
  clearPlaceholder(ctx);
  releaseSlot(ctx, ctx.activeSlotId);
  releaseLiveSlot(ctx);
  setState(ctx, 'idle');
  ctx.url = null;
  ctx.openUrl = null;
  ctx.loading = null;
  ctx.pendingUnload = false;
  if (ctx.posterEl) ctx.posterEl.hidden = false;

  // Reload when it comes back near the viewport (even if `lazy` is false).
  if (typeof IntersectionObserver === 'undefined') {
    enqueueLoad(ctx);
  } else {
    ensureObserver(ctx.options).observe(ctx.stage);
    observedStages.add(ctx.stage);
  }
}

function pruneObserver() {
  // A docsify navigation can remove iframes before their `load` event fires.
  // Do not let those stale loads keep concurrency slots for the next page.
  for (const ctx of Array.from(activeContexts)) {
    if (!ctx.stage.isConnected) {
      releaseSlot(ctx, ctx.activeSlotId);
      ctx.loading = null;
      ctx.state = 'idle';
    }
  }
  for (const ctx of Array.from(liveContexts)) {
    if (!ctx.stage.isConnected) releaseLiveSlot(ctx);
  }

  if (observer) {
    for (const stage of Array.from(observedStages)) {
      if (!stage.isConnected) {
        observer.unobserve(stage);
        observedStages.delete(stage);
      }
    }
  }
  if (unloadObserver) {
    for (const stage of Array.from(unloadObservedStages)) {
      if (!stage.isConnected) {
        unloadObserver.unobserve(stage);
        unloadObservedStages.delete(stage);
      }
    }
  }
}

/**
 * Queues an embed for loading, respecting the concurrency limit and prioritizing
 * the embed closest to the viewport. User-initiated loads jump the queue.
 *
 * @param {EmbedContext} ctx
 * @param {boolean} [priority]
 */
function enqueueLoad(ctx, priority = false) {
  if (ctx.state === 'ready' || ctx.state === 'loading' || ctx.state === 'error') return;
  // Start static model bytes downloading while the viewer app boots. Only
  // models on another origin than the viewer are preloaded: the viewer fetches
  // those with CORS, which matches the preload's mode/credentials.
  if (ctx.options.prefetchModels !== false) {
    prefetchModelAssets(
      resolveModelUrls({ models: ctx.models, attrs: ctx.attrs, base: ctx.base }),
      ctx.viewer,
      ctx.base,
    );
  }
  if (ctx.queued) {
    if (priority) {
      const idx = loadQueue.indexOf(ctx);
      if (idx > 0) {
        loadQueue.splice(idx, 1);
        loadQueue.unshift(ctx);
      }
      ctx.priority = true;
    }
    return;
  }
  ctx.queued = true;
  ctx.priority = !!priority;
  ctx.startPromise = new Promise(resolve => {
    ctx.resolveStart = resolve;
  });
  if (ctx.priority) loadQueue.unshift(ctx);
  else loadQueue.push(ctx);
  pumpQueue();
}

/**
 * Starts queued embeds while there is a free slot.
 *
 * @returns {void}
 */
function pumpQueue() {
  while (activeLoads < maxConcurrent && loadQueue.length > 0) {
    const index = pickNextIndex();
    if (index === -1) return;
    const ctx = loadQueue.splice(index, 1)[0];
    ctx.queued = false;
    ctx.priority = false;
    if (!ctx.stage.isConnected) {
      ctx.resolveStart?.();
      ctx.resolveStart = null;
      ctx.startPromise = null;
      continue;
    }

    if (!acquireLiveSlot(ctx)) {
      // A live sandbox slot filled in the meantime; try later.
      ctx.queued = true;
      loadQueue.unshift(ctx);
      return;
    }

    activeLoads += 1;
    activeContexts.add(ctx);
    ctx.slotHeld = true;
    ctx.activeSlotId = (ctx.slotSeq || 0) + 1;
    ctx.slotSeq = ctx.activeSlotId;
    const slot = ctx.activeSlotId;
    ctx.resolveStart?.();
    ctx.resolveStart = null;
    ctx.startPromise = null;
    // Intentionally not awaited: the slot is released by the iframe load event.
    load(ctx, slot);
  }
}

/**
 * @returns {number} Index of the next context, or -1 when nothing is usable.
 */
function pickNextIndex() {
  let best = -1;
  let bestPriority = false;
  let bestDistance = Infinity;
  for (let i = 0; i < loadQueue.length; i += 1) {
    const ctx = loadQueue[i];
    if (!ctx.stage.isConnected) {
      loadQueue.splice(i, 1);
      i -= 1;
      ctx.queued = false;
      ctx.resolveStart?.();
      ctx.resolveStart = null;
      ctx.startPromise = null;
      continue;
    }
    if (needsLiveSlot(ctx) && liveActive >= maxLiveConcurrent) continue;
    const isPriority = !!ctx.priority;
    const distance = distanceToViewport(ctx.stage);
    if (best === -1 || (isPriority && !bestPriority) || (isPriority === bestPriority && distance < bestDistance)) {
      best = i;
      bestPriority = isPriority;
      bestDistance = distance;
    }
  }
  return best;
}

/**
 * @param {Element} el
 * @returns {number}
 */
function distanceToViewport(el) {
  try {
    const rect = el.getBoundingClientRect();
    const viewportMiddle = (window.innerHeight || 0) / 2;
    return Math.abs(rect.top + rect.height / 2 - viewportMiddle);
  } catch {
    return Infinity;
  }
}

/**
 * Frees a loading slot and starts the next queued embed.
 *
 * @param {EmbedContext} ctx
 * @param {number | null} [slot]
 */
function releaseSlot(ctx, slot = null) {
  if (!ctx.slotHeld) return;
  if (slot != null && ctx.activeSlotId !== slot) return;
  ctx.slotHeld = false;
  ctx.activeSlotId = null;
  activeContexts.delete(ctx);
  activeLoads = Math.max(0, activeLoads - 1);
  pumpQueue();
}

/**
 * A live embed needs one of the global live-sandbox slots (held until unload).
 *
 * @param {EmbedContext} ctx
 * @returns {boolean}
 */
function needsLiveSlot(ctx) {
  return ctx.hasCode && !ctx.workerMode && ctx.live !== false && !ctx.liveSlotHeld;
}

/**
 * @param {EmbedContext} ctx
 * @returns {boolean}
 */
function acquireLiveSlot(ctx) {
  if (!needsLiveSlot(ctx)) return true;
  if (liveActive >= maxLiveConcurrent) return false;
  ctx.liveSlotHeld = true;
  liveContexts.add(ctx);
  liveActive += 1;
  return true;
}

/**
 * @param {EmbedContext} ctx
 */
function releaseLiveSlot(ctx) {
  if (ctx.liveTimer) clearTimeout(ctx.liveTimer);
  ctx.liveTimer = null;
  if (!ctx.liveSlotHeld) return;
  ctx.liveSlotHeld = false;
  liveContexts.delete(ctx);
  liveActive = Math.max(0, liveActive - 1);
  pumpQueue();
}

/**
 * Starts the post-load hold timer for a live sandbox slot. This bounds the
 * boot concurrency window even when the viewer stays loaded forever.
 *
 * @param {EmbedContext} ctx
 */
function startLiveHold(ctx) {
  if (!ctx.liveSlotHeld || ctx.liveTimer) return;
  const ms = ctx.options.liveSlotMs;
  if (!ms) return;
  ctx.liveTimer = setTimeout(() => {
    ctx.liveTimer = null;
    releaseLiveSlot(ctx);
  }, ms);
}

/**
 * Removes a queued embed from the load queue.
 *
 * @param {EmbedContext} ctx
 */
function removeFromQueue(ctx) {
  if (!ctx.queued) return;
  const idx = loadQueue.indexOf(ctx);
  if (idx !== -1) loadQueue.splice(idx, 1);
  ctx.queued = false;
  ctx.priority = false;
  ctx.resolveStart?.();
  ctx.resolveStart = null;
  ctx.startPromise = null;
}

/**
 * Builds/hides the interactive parameter panel for a live snippet.
 *
 * @param {EmbedContext} ctx
 * @param {string} source
 */
function setupParameters(ctx, source) {
  const specs = parseParameters(source);
  const signature = JSON.stringify(specs);
  const changed = signature !== ctx.parameterSignature;
  ctx.parameterSignature = signature;
  ctx.parameterSpecs = specs;
  if (changed) {
    ctx.parameterValues = normalizeValues(specs, ctx.parameterValues);
    ctx.parameterVisible = true;
  } else {
    ctx.parameterValues = normalizeValues(specs, ctx.parameterValues);
  }

  if (!specs.length) {
    if (ctx.parameterPanel) ctx.parameterPanel.hidden = true;
    if (ctx.parameterToggle) ctx.parameterToggle.hidden = true;
    return;
  }

  if (!ctx.parameterPanel) {
    void ensurePuiStyles(ctx.puiCss || '');
    const panel = el('div', 'pui yacv-params');
    panel.setAttribute('data-yacv-params', '');
    panel.setAttribute('data-density', 'compact');
    const head = el('div', 'pui-header');
    head.style.cssText = 'display:flex;align-items:center;justify-content:space-between;gap:8px;padding-bottom:6px;';
    const title = el('h3', 'pui-section-title');
    title.textContent = 'Parameters';
    title.style.margin = '0';
    const actions = el('span', 'pui-actions');
    const reset = el('button', 'pui-button yacv-params-btn');
    reset.type = 'button';
    reset.textContent = 'Reset';
    reset.title = 'Reset parameters to defaults';
    reset.addEventListener('click', () => {
      ctx.parameterValues = defaultValues(ctx.parameterSpecs);
      renderParameters(ctx);
      scheduleParameterRun(ctx);
    });
    const hide = el('button', 'pui-button yacv-params-btn');
    hide.type = 'button';
    hide.textContent = 'Hide';
    hide.title = 'Hide parameter controls';
    hide.addEventListener('click', () => setParameterVisible(ctx, false));
    actions.append(reset, hide);
    head.append(title, actions);
    const body = el('div', 'pui-fields yacv-params-body');
    panel.append(head, body);
    ctx.container.insertBefore(panel, ctx.stage);
    ctx.parameterPanel = panel;

    const toggle = el('button', 'yacv-btn');
    toggle.type = 'button';
    toggle.textContent = 'Params −';
    toggle.title = 'Hide parameter controls';
    toggle.addEventListener('click', () => setParameterVisible(ctx, ctx.parameterVisible === false));
    ctx.actions.insertBefore(toggle, ctx.actions.firstChild);
    ctx.parameterToggle = toggle;
  }

  if (changed) renderParameters(ctx);
  ctx.parameterPanel.hidden = ctx.parameterVisible === false;
  if (ctx.parameterToggle) {
    ctx.parameterToggle.hidden = false;
    ctx.parameterToggle.textContent = ctx.parameterVisible === false ? 'Params +' : 'Params −';
    ctx.parameterToggle.title = ctx.parameterVisible === false
      ? 'Show parameter controls'
      : 'Hide parameter controls';
  }
}

/**
 * @param {EmbedContext} ctx
 * @param {boolean} visible
 */
function setParameterVisible(ctx, visible) {
  ctx.parameterVisible = !!visible;
  if (ctx.parameterPanel) ctx.parameterPanel.hidden = !ctx.parameterVisible;
  if (ctx.parameterToggle) {
    ctx.parameterToggle.textContent = ctx.parameterVisible ? 'Params −' : 'Params +';
    ctx.parameterToggle.title = ctx.parameterVisible
      ? 'Hide parameter controls'
      : 'Show parameter controls';
  }
}

/**
 * @param {EmbedContext} ctx
 */
function renderParameters(ctx) {
  if (!ctx.parameterPanel) return;
  const body = ctx.parameterPanel.querySelector('.yacv-params-body');
  if (!body) return;
  body.textContent = '';
  for (const spec of ctx.parameterSpecs) {
    const row = el('label', 'pui-field yacv-params-row');
    const name = el('span', 'pui-caption yacv-params-name');
    name.textContent = spec.label || spec.name;
    const value = el('span', 'pui-unit yacv-params-value');
    const show = next => {
      if (spec.type === 'enum') {
        value.textContent = String(next);
      } else {
        value.textContent = Number(next).toFixed(spec.type === 'int' ? 0 : 2) +
          (spec.unit ? ` ${spec.unit}` : '');
      }
    };
    show(ctx.parameterValues[spec.name] ?? spec.default);
    const control = el('div', 'pui-control-row');
    if (spec.type === 'enum') {
      const select = document.createElement('select');
      for (const choice of spec.choices || []) {
        const option = document.createElement('option');
        option.value = choice;
        option.textContent = choice;
        select.appendChild(option);
      }
      select.value = String(ctx.parameterValues[spec.name] ?? spec.default);
      select.addEventListener('change', () => {
        ctx.parameterValues[spec.name] = select.value;
        show(select.value);
        scheduleParameterRun(ctx);
      });
      control.append(select);
    } else {
      const input = document.createElement('input');
      input.type = 'range';
      input.min = String(spec.min);
      input.max = String(spec.max);
      input.step = String(spec.step);
      input.value = String(ctx.parameterValues[spec.name] ?? spec.default);
      input.addEventListener('input', () => {
        const raw = Number(input.value);
        const next = spec.type === 'int' ? Math.round(raw) : raw;
        ctx.parameterValues[spec.name] = next;
        show(next);
        scheduleParameterRun(ctx);
      });
      control.append(input, value);
    }
    row.append(name, control);
    body.appendChild(row);
  }
}

/**
 * Re-runs the current source with the selected parameter values. The iframe is
 * kept alive in worker mode, so the viewer camera and scene context persist.
 *
 * @param {EmbedContext} ctx
 */
function scheduleParameterRun(ctx) {
  if (ctx.parameterTimer) clearTimeout(ctx.parameterTimer);
  ctx.parameterTimer = setTimeout(() => {
    ctx.parameterTimer = null;
    void runParameterUpdate(ctx);
  }, 260);
}

/**
 * @param {EmbedContext} ctx
 * @returns {Promise<void>}
 */
async function runParameterUpdate(ctx) {
  if (ctx.parameterBusy) return;
  ctx.parameterBusy = true;
  try {
    if (!ctx.workerMode) {
      await ensureLoaded(ctx);
      reload(ctx);
      return;
    }
    await ensureLoaded(ctx);
    if (ctx.workerPromise) await ctx.workerPromise;
    ctx.workerModels = null;
    await startWorkerRun(ctx, true);
  } finally {
    ctx.parameterBusy = false;
  }
}

/**
 * @param {EmbedContext} ctx
 * @returns {Promise<string | null>}
 */
function ensureCode(ctx) {
  if (ctx.editedCode != null) return Promise.resolve(ctx.editedCode);
  if (ctx.inlineCode) {
    ctx.originalCode = ctx.originalCode ?? ctx.inlineCode;
    return Promise.resolve(ctx.inlineCode);
  }
  if (ctx.fetchedCode != null) {
    ctx.originalCode = ctx.originalCode ?? ctx.fetchedCode;
    return Promise.resolve(ctx.fetchedCode);
  }
  if (!ctx.codeUrl) return Promise.resolve(null);
  if (ctx.codePromise) return ctx.codePromise;
  const resolved = resolveUrl(ctx.codeUrl, ctx.base);
  const promise = fetchCode(resolved).then(code => {
    ctx.fetchedCode = code;
    ctx.originalCode = ctx.originalCode ?? code;
    return code;
  });
  ctx.codePromise = promise.catch(err => {
    ctx.codePromise = null;
    throw err;
  });
  return ctx.codePromise;
}

/**
 * @param {string} url
 * @returns {Promise<string>}
 */
function fetchCode(url) {
  if (fetchCache.has(url)) return fetchCache.get(url);
  const promise = fetch(url, { credentials: 'same-origin' }).then(async response => {
    if (!response.ok) {
      throw new Error(`Failed to fetch ${url} (HTTP ${response.status})`);
    }
    return response.text();
  });
  fetchCache.set(url, promise);
  promise.catch(() => fetchCache.delete(url));
  return promise;
}

/**
 * Loads the iframe (idempotent).
 *
 * @param {EmbedContext} ctx
 * @returns {Promise<EmbedContext>}
 */
function load(ctx, slot = ctx.activeSlotId) {
  if (ctx.state === 'ready') {
    releaseSlot(ctx, slot);
    return Promise.resolve(ctx);
  }
  if (ctx.loading) {
    releaseSlot(ctx, slot);
    return ctx.loading;
  }

  setState(ctx, 'loading');
  if (ctx.posterEl) ctx.posterEl.hidden = false;
  else showPlaceholder(ctx, { spinner: true, text: 'Loading 3D viewer…' });

  const loading = (async () => {
    try {
      if (ctx.iframe) {
        ctx.iframe.remove();
        ctx.iframe = null;
      }
      let code = null;
      if (ctx.live !== false) {
        try {
          code = await ensureCode(ctx);
          if (code && code.trim()) setupParameters(ctx, code);
        } catch (err) {
          // Still show preloaded static models when the Python source is unavailable.
          if (!hasStaticModels(ctx)) throw err;
          // eslint-disable-next-line no-console
          console.warn('[docsify-yacv]', err);
        }
      }

      if (code && ctx.showCode && !ctx.codeWrap) {
        createCodePanel(ctx, code);
        mountCodeToggle(ctx);
      }

      if (slot !== ctx.activeSlotId) return ctx; // aborted by reload/unload

      const hasCode = !!(code && code.trim());
      const viewerHasCode = hasCode && !ctx.workerMode;
      if (!hasCode) releaseLiveSlot(ctx);
      if (hasCode) ensureResourceHints(ctx.viewer, true);
      let params = buildParams({
        hasCode: viewerHasCode,
        models: ctx.models,
        attrs: ctx.attrs,
        options: ctx.options,
        base: ctx.base,
      });
      if (!params && ctx.workerMode && hasCode) {
        // The mesh viewer starts empty; the shared worker feeds it after boot.
        params = new URLSearchParams();
      }
      if (!params) {
        throw new Error('Nothing to show: add build123d code or a .glb/.gltf model.');
      }
      if (viewerHasCode) {
        params.set('pg_code', await encodeCode(withParameters(code, ctx.parameterValues)));
      }
      if (slot !== ctx.activeSlotId) return ctx; // aborted while encoding

      const url = buildViewerUrl(ctx.viewer, params);
      ctx.url = url;

      // The embedded viewer hides the Monaco editor (docsify shows the code).
      // "Open" should give access to the full playground, so unless the editor
      // opacity was configured explicitly, show it in the new tab. Worker-mode
      // and preview-only embeds build that URL lazily in the Open button handler,
      // so their preview never waits for the code.
      ctx.openNeedsCode = hasCode && (ctx.workerMode || ctx.live === false);
      const openParams = new URLSearchParams(params);
      if (hasCode && !ctx.openNeedsCode) {
        const settings = ctx.options.settings || {};
        const editorConfigured =
          ctx.attrs.editor !== undefined ||
          ctx.attrs['pg-opacity-loading'] !== undefined ||
          ctx.attrs.pg_opacity_loading !== undefined ||
          ctx.options.editorExplicit === true ||
          'pg_opacity_loading' in settings ||
          'pg-opacity-loading' in settings ||
          'pgopacityloading' in settings;
        const openEditor = editorConfigured ? params.get('pg_opacity_loading') || '0' : '0.9';
        openParams.set('pg_opacity_loading', openEditor);
        openParams.set('pg_opacity_loaded', openEditor);
      }
      ctx.openUrl = buildViewerUrl(ctx.openViewer, openParams);

      const iframe = document.createElement('iframe');
      iframe.className = 'yacv-iframe';
      iframe.src = url;
      iframe.title = ctx.title || '3D CAD viewer (Yet Another CAD Viewer)';
      iframe.setAttribute(
        'allow',
        'fullscreen; xr-spatial-tracking; clipboard-write; accelerometer; gyroscope',
      );
      iframe.setAttribute('referrerpolicy', 'strict-origin-when-cross-origin');
      iframe.addEventListener('load', () => {
        releaseSlot(ctx, slot);
        if (ctx.iframe !== iframe) return;
        if (ctx.timer) clearTimeout(ctx.timer);
        ctx.timer = null;
        if (ctx.pendingUnload) {
          ctx.pendingUnload = false;
          unload(ctx);
          return;
        }
        if (ctx.posterEl && (!ctx.workerMode || hasStaticModels(ctx))) {
          ctx.posterEl.hidden = true;
        }
        if (ctx.workerMode) {
          setState(ctx, 'ready');
          clearPlaceholder(ctx);
          void attachWorkerModels(ctx, iframe);
          // Once the preview is visible, pre-boot the shared worker so the
          // first Run is fast. workerWarmup=false disables this.
          if (ctx.live === false && !ctx.workerModels) {
            setTimeout(() => {
              if (
                ctx.workerMode &&
                ctx.live === false &&
                ctx.stage.isConnected &&
                !ctx.workerPromise &&
                !ctx.workerModels
              ) {
                warmWorker(ctx);
              }
            }, 1500);
          }
          return;
        }
        startLiveHold(ctx);
        setState(ctx, 'ready');
        clearPlaceholder(ctx);
      });
      iframe.addEventListener('error', () => {
        releaseSlot(ctx, slot);
        releaseLiveSlot(ctx);
        if (ctx.iframe !== iframe) return;
        ctx.pendingUnload = false;
        setState(ctx, 'error');
        showPlaceholder(ctx, {
          text: 'The 3D viewer failed to load. Check your connection or the viewer URL.',
          error: true,
        });
      });

      ctx.iframe = iframe;
      ctx.stage.appendChild(iframe);

      if (ctx.workerMode && ctx.live !== false && hasCode && !ctx.workerModels) {
        void startWorkerRun(ctx);
      }

      // Surface very slow loads instead of an infinite spinner.
      ctx.timer = setTimeout(() => {
        // Never let a hung iframe block the queue for other embeds.
        releaseSlot(ctx, slot);
        releaseLiveSlot(ctx);
        if (ctx.state === 'loading') {
          showPlaceholder(ctx, {
            spinner: true,
            text: 'Still loading — the first build123d run downloads the CAD kernel and can take a while.',
          });
        }
      }, 20000);
    } catch (err) {
      if (slot !== ctx.activeSlotId) return ctx; // aborted
      releaseSlot(ctx, slot);
      releaseLiveSlot(ctx);
      setState(ctx, 'error');
      showPlaceholder(ctx, { text: describeError(err), error: true });
      // eslint-disable-next-line no-console
      console.warn('[docsify-yacv]', err);
    }
    return ctx;
  })();

  // Assign before awaiting anything: static-only loads complete synchronously,
  // so a `finally { ctx.loading = null }` inside the IIFE would be overwritten
  // by this assignment and leave the embed permanently "loading".
  ctx.loading = loading;
  loading.finally(() => {
    if (ctx.loading === loading) ctx.loading = null;
  });
  return loading;
}

/**
 * @param {EmbedContext} ctx
 */
function mountCodeToggle(ctx) {
  if (!ctx.chrome || !ctx.actions || ctx.codeBtn) return;
  const btn = el('button', 'yacv-btn');
  btn.type = 'button';
  btn.appendChild(icon(ICONS.code));
  const label = el('span');
  btn.appendChild(label);
  btn.addEventListener('click', async () => {
    if (ctx.fullscreen) {
      if (!ctx.fsPane) return;
      const show = ctx.fsPane.hidden;
      ctx.fsPane.hidden = !show;
      ctx.container.classList.toggle('yacv-fs-no-editor', !show);
      const fullLabel = btn.querySelector('span');
      if (fullLabel) fullLabel.textContent = show ? 'Hide code' : 'Show code';
      btn.title = show ? 'Hide the fullscreen code editor' : 'Show the fullscreen code editor';
      btn.setAttribute('aria-label', show ? 'Hide code' : 'Show code');
      if (show) requestAnimationFrame(() => ctx.fsEditor?.refresh());
      return;
    }
    const visible = ctx.showCode && !!ctx.codeWrap;
    if (visible) {
      ctx.showCode = false;
      applyCodeVisibility(ctx);
      return;
    }
    ctx.showCode = true;
    if (!ctx.codeWrap) {
      try {
        const code = await ensureCode(ctx);
        if (code) createCodePanel(ctx, code);
      } catch (err) {
        showErrorInStage(ctx, describeError(err));
        return;
      }
    }
    applyCodeVisibility(ctx);
  });
  ctx.actions.insertBefore(btn, ctx.actions.firstChild);
  ctx.codeBtn = btn;
  applyCodeVisibility(ctx);
}

/**
 * @param {EmbedContext} ctx
 */
function applyCodeVisibility(ctx) {
  const hasPanel = !!ctx.codeWrap;
  if (ctx.codeWrap) ctx.codeWrap.hidden = !ctx.showCode;
  if (ctx.codeBtn) {
    ctx.codeBtn.hidden = !hasPanel;
    const label = ctx.codeBtn.querySelector('span');
    if (label) label.textContent = ctx.showCode ? 'Hide code' : 'Show code';
    ctx.codeBtn.title = ctx.showCode ? 'Hide the source code' : 'Show the source code';
    ctx.codeBtn.setAttribute('aria-label', ctx.showCode ? 'Hide code' : 'Show code');
  }
}

/**
 * Adds a highlighted-looking code panel for the given source. Used for
 * `<yacv>` tags and for Python files fetched from disk.
 *
 * @param {EmbedContext} ctx
 * @param {string} code
 */
function createCodePanel(ctx, code) {
  if (ctx.codeWrap) {
    if (ctx.codeWrap.dataset.yacvGenerated === '1') {
      const codeEl = ctx.codeWrap.querySelector('code');
      if (codeEl) codeEl.textContent = code;
    }
    applyCodeVisibility(ctx);
    return;
  }
  const wrap = el('div', 'yacv-code');
  wrap.dataset.yacvGenerated = '1';
  const pre = document.createElement('pre');
  pre.setAttribute('data-lang', 'python');
  const codeEl = document.createElement('code');
  codeEl.className = 'lang-python language-python';
  highlightPython(codeEl, code);
  pre.appendChild(codeEl);
  wrap.appendChild(pre);
  ctx.originalCode = ctx.originalCode ?? code;
  ctx.editedCode = ctx.editedCode ?? code;
  addCopyButton(wrap, () => ctx.editedCode ?? code);
  addEditButton(wrap, ctx);
  ctx.container.before(wrap);
  ctx.codeWrap = wrap;
  applyCodeVisibility(ctx);
}

/** @type {EmbedContext | null} */
let fullscreenCtx = null;

/**
 * Updates the displayed highlighted source without touching the host docsify
 * block.
 *
 * @param {EmbedContext} ctx
 * @param {string} code
 */
function updateCodeDisplay(ctx, code) {
  if (!ctx.codeWrap) return;
  const codeEl = ctx.codeWrap.querySelector('code');
  if (codeEl) highlightPython(codeEl, code);
}

/**
 * @param {EmbedContext} ctx
 * @param {string} message
 * @param {boolean} [error]
 */
function setEditorStatus(ctx, message, error) {
  for (const status of [ctx.inlineStatus, ctx.fsStatus]) {
    if (!status) continue;
    status.textContent = message || '';
    status.classList.toggle('is-error', !!error);
  }
}

/**
 * @param {EmbedContext} ctx
 * @param {string} code
 * @param {'inline' | 'fullscreen' | 'run' | 'reset' | 'sync'} source
 */
function setEditedCode(ctx, code, source) {
  ctx.editedCode = code;
  if (ctx.originalCode == null) ctx.originalCode = code;
  if (source !== 'inline' && ctx.inlineEditor && ctx.inlineEditor.getValue() !== code) {
    ctx.inlineEditor.setValue(code);
  }
  if (source !== 'fullscreen' && ctx.fsEditor && ctx.fsEditor.getValue() !== code) {
    ctx.fsEditor.setValue(code);
  }
  updateCodeDisplay(ctx, code);
}

/**
 * @param {EmbedContext} ctx
 */
function scheduleAutorun(ctx) {
  if (!ctx.autorun || !ctx.editable) return;
  if (ctx.autorunTimer) clearTimeout(ctx.autorunTimer);
  ctx.autorunTimer = setTimeout(() => {
    ctx.autorunTimer = null;
    const code = ctx.editedCode;
    if (code != null && code !== ctx.lastRunCode) void runEditedCode(ctx, code);
  }, 900);
}

/**
 * Runs the current editor source in the shared worker (or the viewer runtime)
 * and applies the result to the same iframe, keeping fullscreen state intact.
 *
 * @param {EmbedContext} ctx
 * @param {string} code
 * @returns {Promise<void>}
 */
function setEditRunning(ctx, running) {
  ctx.runningEdit = running;
  for (const button of ctx.editRunButtons) {
    button.disabled = running;
    button.setAttribute('aria-busy', running ? 'true' : 'false');
  }
}

async function runEditedCode(ctx, code) {
  if (code == null) return;
  if (ctx.runningEdit) return;
  setEditRunning(ctx, true);
  try {
    await runEditedCodeOnce(ctx, code);
  } finally {
    setEditRunning(ctx, false);
    if (ctx.autorun && ctx.editedCode != null && ctx.editedCode !== ctx.lastRunCode) scheduleAutorun(ctx);
  }
}

/**
 * @param {EmbedContext} ctx
 * @param {string} code
 * @returns {Promise<void>}
 */
async function runEditedCodeOnce(ctx, code) {
  if (!code.trim()) {
    showErrorInStage(ctx, 'The code editor is empty.');
    setEditorStatus(ctx, 'Code is empty.', true);
    return;
  }
  if (ctx.autorunTimer) clearTimeout(ctx.autorunTimer);
  ctx.autorunTimer = null;
  setupParameters(ctx, code);
  setEditedCode(ctx, code, 'run');
  ctx.live = true;
  ctx.lastRunCode = code;
  setEditorStatus(ctx, 'Running…');
  if (!ctx.workerMode) {
    setEditorStatus(ctx, 'Rebuilding the viewer with the per-embed runtime…');
    reload(ctx);
    setEditorStatus(ctx, 'Viewer rebuilt.');
    return;
  }
  try {
    if (ctx.workerPromise) await ctx.workerPromise;
    await ensureLoaded(ctx);
    if (!ctx.workerMode) {
      // The worker failed and the embed switched to the per-viewer runtime.
      setEditorStatus(ctx, 'Rebuilding the viewer with the per-embed runtime…');
      reload(ctx);
      setEditorStatus(ctx, 'Viewer rebuilt.');
      return;
    }
    if (ctx.workerPromise) {
      // Loading the mesh viewer started the run with the edited source.
      await ctx.workerPromise;
      setEditRunStatus(ctx);
      return;
    }
    ctx.workerModels = null;
    await startWorkerRun(ctx);
    setEditRunStatus(ctx);
  } catch (err) {
    setEditorStatus(ctx, describeError(err), true);
  }
}

/**
 * @param {EmbedContext} ctx
 */
function setEditRunStatus(ctx) {
  if (ctx.container.getAttribute('data-yacv-worker') === 'error') {
    setEditorStatus(ctx, 'Python failed — see the viewer for the traceback.', true);
    return;
  }
  if (ctx.workerModels && ctx.workerModels.length === 0) {
    setEditorStatus(ctx, 'Ran successfully, but the code did not call show(...).');
    return;
  }
  setEditorStatus(ctx, 'Model updated.');
}

/**
 * @param {EmbedContext} ctx
 * @param {string} code
 */
function onEditorChange(ctx, code, source) {
  setEditedCode(ctx, code, source);
  setEditorStatus(ctx, '');
  scheduleAutorun(ctx);
}

/**
 * @param {EmbedContext} ctx
 * @returns {Promise<void>}
 */
async function openInlineEditor(ctx) {
  if (!ctx.editable) return;
  let code = ctx.editedCode;
  if (code == null) {
    try {
      code = await ensureCode(ctx);
    } catch (err) {
      showErrorInStage(ctx, describeError(err));
      return;
    }
  }
  if (code == null) return;
  if (!ctx.codeWrap) createCodePanel(ctx, code);
  if (!ctx.codeWrap) return;
  ctx.showCode = true;
  applyCodeVisibility(ctx);

  if (!ctx.inlinePane) {
    const pane = el('div', 'yacv-inline-editor');
    const host = el('div', 'yacv-editor-host');
    const actions = el('div', 'yacv-editor-actions');
    const run = el('button', 'yacv-btn yacv-btn-primary');
    run.type = 'button';
    run.appendChild(icon(ICONS.play));
    run.appendChild(document.createTextNode('Run'));
    const reset = el('button', 'yacv-btn');
    reset.type = 'button';
    reset.textContent = 'Reset';
    const done = el('button', 'yacv-btn');
    done.type = 'button';
    done.textContent = 'Done';
    const hint = el('span', 'yacv-editor-hint');
    hint.textContent = ctx.autorun ? 'Auto-runs on pause · Ctrl/⌘+Enter' : 'Ctrl/⌘+Enter to run';
    actions.append(run, reset, hint, done);
    const status = el('p', 'yacv-editor-status');
    status.setAttribute('role', 'status');
    status.setAttribute('aria-live', 'polite');
    pane.append(host, actions, status);
    ctx.codeWrap.appendChild(pane);
    ctx.inlinePane = pane;
    ctx.inlineStatus = status;
    ctx.editRunButtons.push(run);
    run.addEventListener('click', () => void runEditedCode(ctx, ctx.inlineEditor?.getValue() ?? ctx.editedCode ?? code));
    reset.addEventListener('click', () => {
      const original = ctx.originalCode ?? code;
      ctx.inlineEditor?.setValue(original);
      setEditedCode(ctx, original, 'reset');
      setEditorStatus(ctx, 'Reset to the original source.');
    });
    done.addEventListener('click', () => closeInlineEditor(ctx));
    ctx.inlineEditor = await createCodeEditor(host, code, {
      puiCss: ctx.puiCss,
      label: 'build123d code',
      onChange: value => onEditorChange(ctx, value, 'inline'),
      onRun: () => void runEditedCode(ctx, ctx.inlineEditor?.getValue() ?? ctx.editedCode ?? code),
      onEscape: () => closeInlineEditor(ctx),
    });
  }

  ctx.inlineOpen = true;
  ctx.inlinePane.hidden = false;
  const pre = ctx.codeWrap.querySelector('pre');
  if (pre) pre.hidden = true;
  ctx.codeWrap.dataset.editing = 'true';
  if (ctx.inlineEditor && ctx.inlineEditor.getValue() !== (ctx.editedCode ?? code)) {
    ctx.inlineEditor.setValue(ctx.editedCode ?? code);
  }
  requestAnimationFrame(() => {
    ctx.inlineEditor?.refresh();
    ctx.inlineEditor?.focus();
    const area = ctx.inlinePane?.querySelector('textarea');
    if (area) {
      area.setSelectionRange(0, 0);
      area.scrollTop = 0;
      area.scrollLeft = 0;
    }
    ctx.inlineEditor?.refresh();
  });
}

/**
 * @param {EmbedContext} ctx
 */
function closeInlineEditor(ctx) {
  if (!ctx.inlineOpen) return;
  ctx.inlineOpen = false;
  if (ctx.inlinePane) ctx.inlinePane.hidden = true;
  if (ctx.codeWrap) {
    const pre = ctx.codeWrap.querySelector('pre');
    if (pre) pre.hidden = false;
    delete ctx.codeWrap.dataset.editing;
    updateCodeDisplay(ctx, ctx.editedCode ?? ctx.originalCode ?? '');
  }
  applyCodeVisibility(ctx);
}

/**
 * @param {EmbedContext} ctx
 */
function ensureFullscreenPane(ctx) {
  if (ctx.fsPane) return ctx.fsPane;
  const pane = el('div', 'yacv-fs-pane');
  pane.hidden = true;
  const head = el('div', 'yacv-fs-head');
  const label = el('span', 'yacv-fs-title');
  label.textContent = 'Code';
  const badge = el('span', 'yacv-badge');
  badge.textContent = `build123d · ${ctx.version}`;
  const actions = el('div', 'yacv-fs-actions');
  const run = el('button', 'yacv-btn yacv-btn-primary');
  run.type = 'button';
  run.appendChild(icon(ICONS.play));
  run.appendChild(document.createTextNode('Run'));
  const reset = el('button', 'yacv-btn');
  reset.type = 'button';
  reset.textContent = 'Reset';
  actions.append(run, reset);
  head.append(label, badge, actions);
  const host = el('div', 'yacv-fs-editor-host');
  const status = el('p', 'yacv-editor-status');
  status.setAttribute('role', 'status');
  status.setAttribute('aria-live', 'polite');
  pane.append(head, host, status);
  ctx.container.insertBefore(pane, ctx.stage);
  ctx.fsPane = pane;
  ctx.fsStatus = status;
  ctx.fsHost = host;
  ctx.fsRun = run;
  ctx.fsReset = reset;
  ctx.editRunButtons.push(run);
  run.addEventListener('click', () => void runEditedCode(ctx, ctx.fsEditor?.getValue() ?? ctx.editedCode ?? ''));
  reset.addEventListener('click', () => {
    const original = ctx.originalCode ?? ctx.editedCode ?? '';
    ctx.fsEditor?.setValue(original);
    setEditedCode(ctx, original, 'reset');
    setEditorStatus(ctx, 'Reset to the original source.');
  });
  return pane;
}

/**
 * Opens the in-page fullscreen live-coding surface. The existing embed is
 * promoted to a fixed viewport overlay with CSS; the iframe is never moved, so
 * the loaded viewer, camera and shared worker are reused.
 *
 * @param {EmbedContext} ctx
 * @returns {Promise<void>}
 */
async function openFullscreen(ctx) {
  if (ctx.fullscreen) return;
  ctx.fullscreen = true;
  fullscreenCtx = ctx;
  ctx.container.classList.add('yacv-fullscreen');
  const editable = ctx.editable && ctx.hasCode;
  ctx.container.classList.toggle('yacv-fs-no-editor', !editable);
  ctx.container.setAttribute('role', 'dialog');
  ctx.container.setAttribute('aria-modal', 'true');
  ctx.container.setAttribute('aria-label', ctx.title || '3D model fullscreen');
  document.body.classList.add('yacv-fs-open');
  if (ctx.codeWrap) ctx.codeWrap.hidden = true;
  if (ctx.codeBtn) {
    ctx.codeBtn.hidden = false;
    const codeLabel = ctx.codeBtn.querySelector('span');
    if (codeLabel) codeLabel.textContent = 'Hide code';
    ctx.codeBtn.title = 'Hide the fullscreen code editor';
    ctx.codeBtn.setAttribute('aria-label', 'Hide code');
  }
  if (ctx.fsBtn) {
    const label = ctx.fsBtn.querySelector('span');
    if (label) label.textContent = 'Exit';
    ctx.fsBtn.title = 'Exit fullscreen';
    ctx.fsBtn.setAttribute('aria-label', 'Exit fullscreen');
  }

  if (editable) {
    let code = ctx.editedCode;
    if (code == null) {
      try {
        code = await ensureCode(ctx);
      } catch (err) {
        showErrorInStage(ctx, describeError(err));
      }
    }
    if (!ctx.fullscreen) return;
    if (code == null) {
      ctx.container.classList.add('yacv-fs-no-editor');
    }
    if (code != null) {
      const pane = ensureFullscreenPane(ctx);
      pane.hidden = false;
      if (!ctx.fsEditor) {
        ctx.fsEditor = await createCodeEditor(ctx.fsHost, code, {
          puiCss: ctx.puiCss,
          label: 'build123d code',
          onChange: value => onEditorChange(ctx, value, 'fullscreen'),
          onRun: () => void runEditedCode(ctx, ctx.fsEditor?.getValue() ?? ctx.editedCode ?? code),
          onEscape: () => closeFullscreen(ctx),
        });
      } else if (ctx.fsEditor.getValue() !== code) {
        ctx.fsEditor.setValue(code);
      }
    }
  }

  ctx.fsKeyHandler = event => {
    if (event.key === 'Escape') {
      event.preventDefault();
      closeFullscreen(ctx);
      return;
    }
    if (event.key === 'Tab') trapFullscreenFocus(ctx, event);
  };
  ctx.fsResizeHandler = () => ctx.fsEditor?.refresh();
  ctx.fsMessageHandler = event => {
    if (event.source !== ctx.iframe?.contentWindow) return;
    if (event.data && event.data.type === 'yacv:escape') closeFullscreen(ctx);
  };
  document.addEventListener('keydown', ctx.fsKeyHandler);
  window.addEventListener('resize', ctx.fsResizeHandler);
  window.addEventListener('message', ctx.fsMessageHandler);
  if (ctx.stage) void ensureLoaded(ctx);
  requestAnimationFrame(() => {
    ctx.fsEditor?.refresh();
    ctx.fsEditor?.focus();
    const area = ctx.fsHost?.querySelector('textarea');
    if (area) {
      area.setSelectionRange(0, 0);
      area.scrollTop = 0;
      area.scrollLeft = 0;
    }
    ctx.fsEditor?.refresh();
  });
}

/**
 * @param {EmbedContext} ctx
 */
function closeFullscreen(ctx) {
  if (!ctx.fullscreen) return;
  ctx.fullscreen = false;
  if (fullscreenCtx === ctx) fullscreenCtx = null;
  ctx.container.classList.remove('yacv-fullscreen', 'yacv-fs-no-editor');
  ctx.container.removeAttribute('role');
  ctx.container.removeAttribute('aria-modal');
  ctx.container.removeAttribute('aria-label');
  document.body.classList.remove('yacv-fs-open');
  if (ctx.fsPane) ctx.fsPane.hidden = true;
  if (ctx.codeWrap) applyCodeVisibility(ctx);
  if (ctx.fsEditor) updateCodeDisplay(ctx, ctx.fsEditor.getValue());
  if (ctx.fsKeyHandler) document.removeEventListener('keydown', ctx.fsKeyHandler);
  if (ctx.fsResizeHandler) window.removeEventListener('resize', ctx.fsResizeHandler);
  if (ctx.fsMessageHandler) window.removeEventListener('message', ctx.fsMessageHandler);
  ctx.fsKeyHandler = null;
  ctx.fsResizeHandler = null;
  ctx.fsMessageHandler = null;
  if (ctx.fsBtn) {
    const label = ctx.fsBtn.querySelector('span');
    if (label) label.textContent = 'Fullscreen';
    ctx.fsBtn.title = ctx.editable && ctx.hasCode ? 'Fullscreen live editor' : 'Fullscreen viewer';
    ctx.fsBtn.setAttribute('aria-label', ctx.editable && ctx.hasCode ? 'Fullscreen live editor' : 'Fullscreen viewer');
    ctx.fsBtn.focus();
  }
}

/**
 * Keeps Tab focus inside the fullscreen dialog. The viewer iframe is a separate
 * document, so this only covers parent-frame controls; its own Escape bridge
 * handles closing from inside the viewer.
 *
 * @param {EmbedContext} ctx
 * @param {KeyboardEvent} event
 */
function trapFullscreenFocus(ctx, event) {
  const selector =
    'button:not([disabled]), textarea:not([disabled]), input:not([disabled]), select:not([disabled]), a[href], iframe, [tabindex]:not([tabindex="-1"])';
  const focusable = Array.from(ctx.container.querySelectorAll(selector)).filter(
    node => node.offsetParent !== null && !node.hasAttribute('hidden'),
  );
  if (focusable.length === 0) return;
  const first = focusable[0];
  const last = focusable[focusable.length - 1];
  const active = document.activeElement;
  if (!ctx.container.contains(active)) {
    event.preventDefault();
    (event.shiftKey ? last : first).focus();
    return;
  }
  if (event.shiftKey && active === first) {
    event.preventDefault();
    last.focus();
  } else if (!event.shiftKey && active === last) {
    event.preventDefault();
    first.focus();
  }
}

/**
 * @param {EmbedContext} ctx
 */
function addFullscreenButton(ctx) {
  if (!ctx.chrome || !ctx.actions) return;
  const btn = el('button', 'yacv-btn');
  btn.type = 'button';
  btn.title = ctx.editable && ctx.hasCode ? 'Fullscreen live editor' : 'Fullscreen viewer';
  btn.setAttribute('aria-label', btn.title);
  btn.appendChild(icon(ICONS.fullscreen));
  const label = el('span');
  label.textContent = 'Fullscreen';
  btn.appendChild(label);
  btn.addEventListener('click', () => {
    if (ctx.fullscreen) closeFullscreen(ctx);
    else void openFullscreen(ctx);
  });
  ctx.actions.appendChild(btn);
  ctx.fsBtn = btn;
}

/**
 * Reads the same-origin viewer API once the app has mounted.
 *
 * @param {HTMLIFrameElement} iframe
 * @returns {any | null}
 */
function viewerApi(iframe) {
  try {
    return iframe.contentWindow && iframe.contentWindow.__b3dLiveViewer;
  } catch {
    return null;
  }
}

/**
 * @param {HTMLIFrameElement} iframe
 * @param {number} [timeout]
 * @returns {Promise<any | null>}
 */
async function waitForViewerApi(iframe, timeout = 3000) {
  const start = performance.now();
  while (performance.now() - start < timeout) {
    const api = viewerApi(iframe);
    if (api) return api;
    await new Promise(resolve => setTimeout(resolve, 50));
  }
  return null;
}

/**
 * @param {EmbedContext} ctx
 * @returns {string}
 */
function viewerTargetOrigin(ctx) {
  try {
    return new URL(ctx.viewer, document.baseURI).origin;
  } catch {
    return '*';
  }
}

/**
 * @param {EmbedContext} ctx
 * @param {'booting' | 'ready' | 'error' | null} state
 * @param {string} [detail] Short status shown in the toolbar while booting.
 */
function setWorkerState(ctx, state, detail) {
  if (state) ctx.container.setAttribute('data-yacv-worker', state);
  else ctx.container.removeAttribute('data-yacv-worker');
  if (ctx.workerStatus) {
    ctx.workerStatus.dataset.state = state || '';
    ctx.workerStatus.textContent =
      state === 'booting'
        ? detail || 'Booting Python…'
        : state === 'error'
          ? 'Python failed'
          : '';
  }
  if (state !== 'booting') hideWorkerProgress(ctx);
}

const WORKER_STAGE_STATUS = {
  runtime: 'Starting Python…',
  packages: 'Installing build123d…',
  ready: 'Python ready',
  code: 'Running build123d…',
  export: 'Preparing model…',
};

/**
 * Shows a staged progress strip over the poster/placeholder/viewer. The bar is
 * milestone-based (Pyodide has no byte-level progress API) with a spinner for
 * the long package-install phase.
 *
 * @param {EmbedContext} ctx
 * @param {{ stage?: string, label?: string, progress?: number }} progress
 */
function showWorkerProgress(ctx, progress) {
  if (!ctx.workerMode || !ctx.progressEl) return;
  const stage = String((progress && progress.stage) || '');
  setWorkerState(ctx, 'booting');
  const value = Number(progress && progress.progress);
  const known = Number.isFinite(value);
  ctx.progressEl.hidden = false;
  if (!ctx.progressStarted) {
    ctx.progressStarted = Date.now();
    ctx.progressTicker = setInterval(() => updateProgressElapsed(ctx), 1000);
  }
  updateProgressElapsed(ctx);
  ctx.progressEl.dataset.stage = stage;
  ctx.progressEl.dataset.indeterminate = known ? 'false' : 'true';
  ctx.progressLabel.textContent = String((progress && progress.label) || 'Working…');
  if (known) {
    const percent = Math.max(0, Math.min(100, Math.round(value * 100)));
    ctx.progressFill.style.width = `${percent}%`;
    ctx.progressTrack.setAttribute('aria-valuenow', String(percent));
  } else {
    ctx.progressFill.style.width = '35%';
    ctx.progressTrack.removeAttribute('aria-valuenow');
  }
  if (ctx.workerStatus) {
    ctx.workerStatus.textContent = WORKER_STAGE_STATUS[stage] || 'Booting Python…';
  }
}

/**
 * @param {EmbedContext} ctx
 */
function hideWorkerProgress(ctx) {
  if (!ctx.progressEl) return;
  if (ctx.progressTicker) clearInterval(ctx.progressTicker);
  ctx.progressTicker = null;
  ctx.progressStarted = 0;
  ctx.progressElapsed.textContent = '';
  ctx.progressEl.hidden = true;
  ctx.progressFill.style.width = '0%';
  ctx.progressTrack.removeAttribute('aria-valuenow');
  ctx.progressEl.dataset.indeterminate = 'false';
}

/**
 * @param {EmbedContext} ctx
 */
function updateProgressElapsed(ctx) {
  if (!ctx.progressStarted || !ctx.progressElapsed) return;
  const seconds = Math.floor((Date.now() - ctx.progressStarted) / 1000);
  ctx.progressElapsed.textContent = seconds > 0 ? `${seconds}s` : '';
}

/**
 * @param {EmbedContext} ctx
 * @param {{ stage?: string, label?: string, progress?: number }} progress
 */
function onWorkerProgress(ctx, progress) {
  if (!ctx.workerMode) return;
  showWorkerProgress(ctx, progress);
}

/**
 * Applies worker output to the viewer, using the same-origin API when possible
 * and the cross-origin postMessage bridge otherwise.
 *
 * @param {EmbedContext} ctx
 */
function applyWorkerModels(ctx) {
  if (!ctx.workerMode || ctx.workerModels == null) return;
  const iframe = ctx.iframe;
  if (!iframe || !iframe.contentWindow) return;
  const models = ctx.workerModels;

  const nextNames = new Set();
  for (const model of models) nextNames.add(model.name);

  const api = ctx.sameOriginViewer ? viewerApi(iframe) : null;
  if (api) {
    const ViewerBlob = iframe.contentWindow.Blob || Blob;
    for (const model of models) {
      try {
        // Construct the Blob in the viewer realm: a Blob created in the parent
        // frame fails `instanceof Blob` inside the iframe and is treated as a URL.
        api.loadMesh(new ViewerBlob([model.bytes], { type: 'model/gltf-binary' }), model.name);
      } catch (err) {
        // eslint-disable-next-line no-console
        console.warn('[docsify-yacv] Could not load worker model', model.name, err);
      }
    }
    for (const name of ctx.appliedWorkerNames || []) {
      if (!nextNames.has(name)) {
        try {
          api.removeMesh(name);
        } catch {
          // ignore
        }
      }
    }
  } else {
    // Cross-origin viewer: transfer a copy of each GLB to the bridge in
    // viewer/index.html.
    const target = viewerTargetOrigin(ctx);
    for (const model of models) {
      const copy = model.bytes.slice();
      try {
        iframe.contentWindow.postMessage(
          { type: 'yacv:model', name: model.name, bytes: copy.buffer },
          target,
          [copy.buffer],
        );
      } catch (err) {
        // eslint-disable-next-line no-console
        console.warn('[docsify-yacv] Could not send worker model', model.name, err);
      }
    }
    for (const name of ctx.appliedWorkerNames || []) {
      if (!nextNames.has(name)) {
        try {
          iframe.contentWindow.postMessage({ type: 'yacv:remove', name }, target);
        } catch {
          // ignore
        }
      }
    }
  }

  ctx.appliedWorkerNames = [...nextNames];
  setWorkerState(ctx, 'ready');
  if (models.length === 0) {
    showPlaceholder(ctx, {
      text: 'No objects were shown. Call show(...) to display a model.',
    });
    return;
  }
  clearPlaceholder(ctx);
  if (ctx.posterEl) ctx.posterEl.hidden = true;
}

/**
 * Waits for a same-origin viewer API or a cross-origin bridge response.
 *
 * @param {EmbedContext} ctx
 * @param {HTMLIFrameElement} iframe
 * @param {number} [timeout]
 * @returns {Promise<boolean>}
 */
async function waitForViewerBridge(ctx, iframe, timeout = 2500) {
  if (ctx.sameOriginViewer) {
    const api = await waitForViewerApi(iframe, Math.min(timeout, 1500));
    if (api) return true;
  }
  const target = viewerTargetOrigin(ctx);
  return new Promise(resolve => {
    let done = false;
    const finish = ok => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      window.removeEventListener('message', onMessage);
      resolve(ok);
    };
    const onMessage = event => {
      if (event.source !== iframe.contentWindow) return;
      const data = event.data;
      if (data && data.type === 'yacv:ready') finish(true);
    };
    const timer = setTimeout(() => finish(false), timeout);
    window.addEventListener('message', onMessage);
    try {
      iframe.contentWindow?.postMessage({ type: 'yacv:ping' }, target);
    } catch {
      finish(false);
    }
  });
}

/**
 * Falls back to a Pyodide instance inside the viewer when the shared worker or
 * its bridge cannot start (CSP, network, unsupported viewer).
 *
 * @param {EmbedContext} ctx
 * @param {unknown} reason
 */
function fallbackToViewerRuntime(ctx, reason) {
  if (!ctx.workerMode) return;
  // eslint-disable-next-line no-console
  console.warn('[docsify-yacv] Shared worker unavailable; using the per-viewer runtime:', reason);
  ctx.workerMode = false;
  ctx.openNeedsCode = false;
  ctx.workerModels = null;
  ctx.appliedWorkerNames = [];
  setWorkerState(ctx, null);
  reload(ctx);
}

/**
 * Applies worker output to a freshly loaded mesh viewer.
 *
 * @param {EmbedContext} ctx
 * @param {HTMLIFrameElement} iframe
 */
async function attachWorkerModels(ctx, iframe) {
  const bridge = await waitForViewerBridge(ctx, iframe);
  if (ctx.iframe !== iframe) return;
  if (!bridge) {
    fallbackToViewerRuntime(ctx, 'the viewer has no same-origin API or postMessage bridge');
    return;
  }
  applyWorkerModels(ctx);
  if (ctx.live !== false && !ctx.workerModels && !ctx.workerPromise) {
    void startWorkerRun(ctx);
  }
}

/**
 * @param {EmbedContext} ctx
 * @param {Array<{ name: string, hash: string | null, bytes: Uint8Array }>} models
 * @returns {Promise<void>}
 */
async function applyWorkerModelsWhenReady(ctx, models) {
  ctx.workerModels = models;
  if (!ctx.iframe || ctx.state !== 'ready') return;
  const bridge = await waitForViewerBridge(ctx, ctx.iframe);
  if (!bridge) {
    fallbackToViewerRuntime(ctx, 'the viewer bridge disappeared');
    return;
  }
  applyWorkerModels(ctx);
}

/**
 * Runs this embed's code in the shared Python worker and applies the resulting
 * GLBs to the mesh viewer. Deterministic results are cached in IndexedDB.
 *
 * @param {EmbedContext} ctx
 * @returns {Promise<void> | null}
 */
function startWorkerRun(ctx, force = false) {
  if (!ctx.workerMode || ctx.workerPromise || (ctx.workerModels && !force)) return ctx.workerPromise;
  ctx.workerPromise = (async () => {
    try {
      const source = await ensureCode(ctx);
      if (!source || !source.trim()) return;
      setupParameters(ctx, source);
      const code = withParameters(source, ctx.parameterValues);
      const cacheInput = { code, settings: ctx.workerSettings, workerUrl: ctx.workerUrl };

      if (ctx.cache) {
        const cached = await getCachedResult(cacheInput);
        if (cached && cached.length) {
          await applyWorkerModelsWhenReady(ctx, cached);
          return;
        }
      }

      setWorkerState(ctx, 'booting');
      showWorkerProgress(ctx, {
        stage: 'runtime',
        label: 'Starting the Python runtime…',
        progress: 0.05,
      });
      const runtime = getWorkerRuntime(
        ctx.workerUrl,
        ctx.workerSettings,
        ctx.options.workerIdleMs,
        ctx.options.sharedWorker,
      );
      const unsubscribe = runtime.onProgress(progress => onWorkerProgress(ctx, progress));
      ctx.workerUnsubscribe = unsubscribe;
      try {
        const models = await runtime.run(code);
        if (!ctx.workerMode) return; // fell back to the viewer runtime meanwhile
        if (ctx.cache) await putCachedResult(cacheInput, models);
        await applyWorkerModelsWhenReady(ctx, models);
      } finally {
        unsubscribe();
        if (ctx.workerUnsubscribe === unsubscribe) ctx.workerUnsubscribe = null;
        hideWorkerProgress(ctx);
      }
    } catch (err) {
      if (ctx.workerMode && err && err.phase === 'boot') {
        fallbackToViewerRuntime(ctx, err);
        return;
      }
      setWorkerState(ctx, 'error');
      // eslint-disable-next-line no-console
      console.warn('[docsify-yacv] Python worker:', err);
    } finally {
      ctx.workerPromise = null;
    }
  })();
  return ctx.workerPromise;
}

/**
 * Warms the shared worker when the reader shows intent (preview-only embeds).
 *
 * @param {EmbedContext} ctx
 */
function warmWorkerOnIntent(ctx) {
  if (ctx.options.workerWarmup === false) return;
  const start = () => warmWorker(ctx, true);
  ctx.container.addEventListener('pointerenter', start, { once: true });
  ctx.container.addEventListener('pointerdown', start, { once: true });
  ctx.container.addEventListener('focusin', start, { once: true });
}

/**
 * Warms the shared worker without running code (on an idle callback).
 *
 * @param {EmbedContext} ctx
 */
/** @type {Set<string>} */
const warmedWorkers = new Set();
function warmWorker(ctx, allowSpecial = false) {
  if (!ctx.workerMode || ctx.options.workerWarmup === false) return;
  const base = {
    version: ctx.options.version,
    debug: toBool(ctx.options.debug, false),
    constraints: normalizeConstraints(ctx.options.constraints || ''),
  };
  const isBase =
    base.version === ctx.workerSettings.version &&
    base.debug === ctx.workerSettings.debug &&
    base.constraints === ctx.workerSettings.constraints;
  if (!allowSpecial && !isBase) return;

  const key = `${ctx.workerUrl}|${ctx.workerSettings.version}|${ctx.workerSettings.debug}|${ctx.workerSettings.constraints}`;
  if (warmedWorkers.has(key)) return;

  const start = async () => {
    // Do not boot Pyodide when this embed already has a cached result.
    if (ctx.cache) {
      try {
        const code = await ensureCode(ctx);
        if (code && code.trim()) {
          const cached = await getCachedResult({
            code,
            settings: ctx.workerSettings,
            workerUrl: ctx.workerUrl,
          });
          if (cached && cached.length) return;
        }
      } catch {
        // Ignore and warm normally.
      }
    }
    if (warmedWorkers.has(key)) return;
    warmedWorkers.add(key);
    const runtime = getWorkerRuntime(
      ctx.workerUrl,
      ctx.workerSettings,
      ctx.options.workerIdleMs,
      ctx.options.sharedWorker,
    );
    const unsubscribe = runtime.onProgress(progress => onWorkerProgress(ctx, progress));
    ctx.warmUnsubscribe = unsubscribe;
    runtime
      .ensure()
      .then(() => {
        unsubscribe();
        if (ctx.warmUnsubscribe === unsubscribe) ctx.warmUnsubscribe = null;
        if (ctx.workerMode && !ctx.workerPromise) setWorkerState(ctx, 'ready');
      })
      .catch(err => {
        unsubscribe();
        if (ctx.warmUnsubscribe === unsubscribe) ctx.warmUnsubscribe = null;
        if (ctx.workerMode && !ctx.workerPromise) setWorkerState(ctx, 'error');
        // eslint-disable-next-line no-console
        console.warn('[docsify-yacv] Python worker warmup failed:', err);
      });
  };
  if (typeof requestIdleCallback === 'function') requestIdleCallback(() => void start(), { timeout: 2000 });
  else setTimeout(() => void start(), 800);
}

/**
 * Starts the full live sandbox for preview-only embeds (auto-load=false).
 *
 * @param {EmbedContext} ctx
 */
function addRunButton(ctx) {
  if (!ctx.chrome || !ctx.actions) return;
  const btn = el('button', 'yacv-btn');
  btn.type = 'button';
  btn.title = 'Run this build123d code in the browser';
  btn.setAttribute('aria-label', 'Run build123d');
  btn.appendChild(icon(ICONS.play));
  const label = el('span');
  label.textContent = 'Run build123d';
  btn.appendChild(label);
  btn.addEventListener('click', async () => {
    ctx.live = true;
    if (ctx.workerMode) {
      btn.disabled = true;
      const text = btn.querySelector('span');
      if (text) text.textContent = 'Building…';
      try {
        await ensureLoaded(ctx);
        await startWorkerRun(ctx);
      } finally {
        btn.remove();
      }
      return;
    }
    btn.remove();
    reload(ctx);
  });
  ctx.actions.insertBefore(btn, ctx.actions.firstChild);
}

/**
 * Builds the Open URL with the live code for preview-only embeds. This fetches
 * external sources on demand, never during preview startup.
 *
 * @param {EmbedContext} ctx
 * @returns {Promise<string | null>}
 */
async function buildLiveOpenUrl(ctx) {
  const code = await ensureCode(ctx);
  if (!code || !code.trim()) return null;
  const params =
    buildParams({
      hasCode: true,
      models: ctx.models,
      attrs: ctx.attrs,
      options: ctx.options,
      base: ctx.base,
    }) || new URLSearchParams();
  params.set('pg_code', await encodeCode(withParameters(code, ctx.parameterValues)));
  const settings = ctx.options.settings || {};
  const editorConfigured =
    ctx.attrs.editor !== undefined ||
    ctx.attrs['pg-opacity-loading'] !== undefined ||
    ctx.attrs.pg_opacity_loading !== undefined ||
    ctx.options.editorExplicit === true ||
    'pg_opacity_loading' in settings ||
    'pg-opacity-loading' in settings ||
    'pgopacityloading' in settings;
  const openEditor = editorConfigured ? params.get('pg_opacity_loading') || '0' : '0.9';
  params.set('pg_opacity_loading', openEditor);
  params.set('pg_opacity_loaded', openEditor);
  return buildViewerUrl(ctx.openViewer, params);
}

/**
 * Adds a static drawing-sheet action. Sheets are SVG/PNG URLs supplied with
 * `sheet`/`sheets`; they are independent from the 3D models.
 * @param {EmbedContext} ctx
 */
function addSheetButton(ctx) {
  if (!ctx.chrome || !ctx.sheets || ctx.sheets.length === 0) return;
  void ensurePuiStyles(ctx.puiCss || '');
  const btn = el('button', 'pui-button yacv-sheet-button');
  btn.type = 'button';
  btn.title = ctx.sheets.length > 1 ? 'Choose a drawing sheet' : 'Show drawing sheet';
  btn.setAttribute('aria-label', btn.title);
  const label = el('span');
  label.textContent = 'Sheet';
  btn.appendChild(label);
  btn.addEventListener('click', () => openSheet(ctx, ctx.sheetIndex || 0));
  ctx.actions.appendChild(btn);
  ctx.sheetButton = btn;
}

/**
 * @param {EmbedContext} ctx
 * @param {number} index
 */
function openSheet(ctx, index) {
  if (!ctx.sheets || !ctx.sheets.length) return;
  const layer = ensureSheetLayer(ctx);
  ctx.sheetIndex = Math.max(0, Math.min(ctx.sheets.length - 1, index));
  const image = layer.querySelector('.yacv-sheet-image');
  const select = layer.querySelector('.yacv-sheet-select');
  const title = layer.querySelector('.yacv-sheet-title');
  if (select) select.value = String(ctx.sheetIndex);
  if (title) title.textContent = ctx.title || 'Drawing sheet';
  image.onload = () => fitSheet(ctx);
  image.onerror = () => {
    image.alt = 'Could not load the drawing sheet';
    image.removeAttribute('src');
  };
  image.src = ctx.sheets[ctx.sheetIndex];
  layer.hidden = false;
  document.documentElement.classList.add('yacv-sheet-open');
  fitSheet(ctx);
}

/**
 * @param {EmbedContext} ctx
 * @returns {HTMLElement}
 */
function ensureSheetLayer(ctx) {
  if (ctx.sheetLayer) return ctx.sheetLayer;
  const layer = el('div', 'yacv-sheet-layer');
  layer.hidden = true;
  layer.setAttribute('role', 'dialog');
  layer.setAttribute('aria-modal', 'true');
  layer.setAttribute('aria-label', 'Drawing sheet');

  const toolbar = el('div', 'pui yacv-sheet-toolbar');
  const title = el('span', 'yacv-sheet-title');
  title.textContent = ctx.title || 'Drawing sheet';
  const select = el('select', 'yacv-sheet-select');
  select.title = 'Switch drawing sheet';
  for (let i = 0; i < ctx.sheets.length; i += 1) {
    const option = document.createElement('option');
    option.value = String(i);
    option.textContent = sheetLabel(ctx.sheets[i], i);
    select.appendChild(option);
  }
  if (ctx.sheets.length <= 1) select.hidden = true;
  select.addEventListener('change', () => openSheet(ctx, Number(select.value)));
  const fit = el('button', 'pui-button');
  fit.type = 'button';
  fit.textContent = 'Fit';
  fit.addEventListener('click', () => fitSheet(ctx));
  const close = el('button', 'pui-button');
  close.type = 'button';
  close.textContent = 'Close';
  close.addEventListener('click', () => closeSheet(ctx));
  const actions = el('span', 'pui-actions');
  actions.append(select, fit, close);
  toolbar.append(title, actions);

  const viewport = el('div', 'yacv-sheet-viewport');
  const image = document.createElement('img');
  image.className = 'yacv-sheet-image';
  image.alt = 'Drawing sheet';
  image.draggable = false;
  viewport.appendChild(image);
  layer.append(toolbar, viewport);
  document.body.appendChild(layer);
  ctx.sheetLayer = layer;

  viewport.addEventListener('pointerdown', event => {
    ctx.sheetDrag = { x: event.clientX, y: event.clientY,
      sx: ctx.sheetX, sy: ctx.sheetY };
    viewport.setPointerCapture(event.pointerId);
    viewport.classList.add('is-dragging');
  });
  viewport.addEventListener('pointermove', event => {
    if (!ctx.sheetDrag) return;
    ctx.sheetX = ctx.sheetDrag.sx + event.clientX - ctx.sheetDrag.x;
    ctx.sheetY = ctx.sheetDrag.sy + event.clientY - ctx.sheetDrag.y;
    applySheetTransform(ctx);
  });
  const end = event => {
    if (!ctx.sheetDrag) return;
    ctx.sheetDrag = null;
    viewport.classList.remove('is-dragging');
    try { viewport.releasePointerCapture(event.pointerId); } catch { /* ignore */ }
  };
  viewport.addEventListener('pointerup', end);
  viewport.addEventListener('pointercancel', end);
  viewport.addEventListener('wheel', event => {
    if (layer.hidden) return;
    event.preventDefault();
    const factor = event.deltaY < 0 ? 1.12 : 1 / 1.12;
    zoomSheet(ctx, factor, event.clientX, event.clientY);
  }, { passive: false });
  layer.addEventListener('keydown', event => {
    if (event.key === 'Escape') closeSheet(ctx);
  });
  return layer;
}

/**
 * @param {string} url
 * @param {number} index
 */
function sheetLabel(url, index) {
  try {
    const name = decodeURIComponent(new URL(url).pathname.split('/').pop() || '');
    return name.replace(/\.(svg|png|webp)$/i, '') || `Sheet ${index + 1}`;
  } catch {
    return `Sheet ${index + 1}`;
  }
}

function fitSheet(ctx) {
  const layer = ctx.sheetLayer;
  if (!layer) return;
  const viewport = layer.querySelector('.yacv-sheet-viewport');
  const image = layer.querySelector('.yacv-sheet-image');
  if (!viewport || !image) return;
  const width = viewport.clientWidth;
  const height = viewport.clientHeight;
  if (width < 2 || height < 2) {
    requestAnimationFrame(() => fitSheet(ctx));
    return;
  }
  const naturalWidth = image.naturalWidth || 800;
  const naturalHeight = image.naturalHeight || 600;
  ctx.sheetScale = Math.max(0.02, Math.min((width - 32) / naturalWidth,
                                            (height - 32) / naturalHeight));
  ctx.sheetX = (width - naturalWidth * ctx.sheetScale) / 2;
  ctx.sheetY = (height - naturalHeight * ctx.sheetScale) / 2;
  applySheetTransform(ctx);
}

function applySheetTransform(ctx) {
  const layer = ctx.sheetLayer;
  if (!layer) return;
  const image = layer.querySelector('.yacv-sheet-image');
  if (image) {
    image.style.transform =
      `translate(${ctx.sheetX}px, ${ctx.sheetY}px) scale(${ctx.sheetScale})`;
  }
}

function zoomSheet(ctx, factor, clientX, clientY) {
  const layer = ctx.sheetLayer;
  if (!layer) return;
  const viewport = layer.querySelector('.yacv-sheet-viewport');
  const rect = viewport.getBoundingClientRect();
  const mx = clientX - rect.left;
  const my = clientY - rect.top;
  const wx = (mx - ctx.sheetX) / ctx.sheetScale;
  const wy = (my - ctx.sheetY) / ctx.sheetScale;
  ctx.sheetScale = Math.max(0.05, Math.min(20, ctx.sheetScale * factor));
  ctx.sheetX = mx - wx * ctx.sheetScale;
  ctx.sheetY = my - wy * ctx.sheetScale;
  applySheetTransform(ctx);
}

function closeSheet(ctx) {
  if (ctx.sheetLayer) ctx.sheetLayer.hidden = true;
  document.documentElement.classList.remove('yacv-sheet-open');
}

/**
 * Downloads the current source with parameter values baked in.
 * @param {EmbedContext} ctx
 */
function addPartButton(ctx) {
  if (!ctx.chrome || !ctx.hasCode) return;
  const btn = el('button', 'yacv-btn');
  btn.type = 'button';
  btn.title = 'Download this parameter variation as part.py';
  btn.setAttribute('aria-label', btn.title);
  const label = el('span');
  label.textContent = 'Part.py';
  btn.appendChild(label);
  btn.addEventListener('click', async () => {
    try {
      const source = await ensureCode(ctx);
      if (!source || !source.trim()) throw new Error('No Python source to export');
      const text = standalonePartPy(source, ctx.parameterValues);
      const blob = new Blob([text], { type: 'text/x-python;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = 'part.py';
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (err) {
      // eslint-disable-next-line no-console
      console.error('[docsify-yacv] Part.py export failed:', err);
    }
  });
  ctx.actions.appendChild(btn);
}

/**
 * @param {EmbedContext} ctx
 */
function addOpenButton(ctx) {
  const btn = el('button', 'yacv-btn');
  btn.type = 'button';
  btn.title = 'Open this model in the full yacv viewer';
  btn.setAttribute('aria-label', btn.title);
  btn.appendChild(icon(ICONS.open));
  const label = el('span');
  label.textContent = 'Open';
  btn.appendChild(label);
  btn.addEventListener('click', async () => {
    const previewOnly = ctx.openNeedsCode || (ctx.live === false && ctx.hasCode);
    if (!previewOnly) {
      const openUrl = ctx.openUrl || ctx.url;
      if (openUrl) {
        window.open(openUrl, '_blank', 'noopener,noreferrer');
        return;
      }
    }
    // Open the tab synchronously so popup blockers do not reject it, then
    // navigate it once the viewer URL (with compressed code) is ready.
    const pending = window.open('', '_blank');
    btn.disabled = true;
    try {
      let url = ctx.openUrl || ctx.url;
      if (previewOnly) {
        try {
          url = (await buildLiveOpenUrl(ctx)) || url;
          ctx.openUrl = url;
          ctx.openNeedsCode = false;
        } catch (err) {
          // eslint-disable-next-line no-console
          console.warn('[docsify-yacv] Could not build the Open URL:', err);
        }
      } else {
        await ensureLoaded(ctx);
        url = ctx.openUrl || ctx.url;
      }
      if (url && pending) {
        pending.opener = null;
        pending.location.href = url;
      } else if (url) {
        window.open(url, '_blank', 'noopener,noreferrer');
      } else if (pending) {
        pending.close();
      }
    } finally {
      btn.disabled = false;
    }
  });
  ctx.actions.appendChild(btn);
}

/**
 * @param {EmbedContext} ctx
 */
function addReloadButton(ctx) {
  const btn = el('button', 'yacv-btn');
  btn.type = 'button';
  btn.title = 'Reload the 3D viewer';
  btn.setAttribute('aria-label', btn.title);
  btn.appendChild(icon(ICONS.reload));
  const label = el('span');
  label.textContent = 'Reload';
  btn.appendChild(label);
  btn.addEventListener('click', () => reload(ctx));
  ctx.actions.appendChild(btn);
}

/**
 * @param {EmbedContext} ctx
 * @returns {Promise<void>}
 */
async function ensureLoaded(ctx) {
  if (ctx.state === 'ready') return;
  if (ctx.state === 'error') reload(ctx);
  if (ctx.loading) {
    await ctx.loading;
    return;
  }
  enqueueLoad(ctx, true);
  if (ctx.loading) {
    await ctx.loading;
    return;
  }
  if (ctx.startPromise) {
    await ctx.startPromise;
    if (ctx.loading) await ctx.loading;
  }
}

/**
 * @param {EmbedContext} ctx
 */
function reload(ctx) {
  if (ctx.timer) clearTimeout(ctx.timer);
  ctx.timer = null;
  if (ctx.liveTimer) clearTimeout(ctx.liveTimer);
  ctx.liveTimer = null;
  if (ctx.iframe) {
    ctx.iframe.remove();
    ctx.iframe = null;
  }
  releaseSlot(ctx, ctx.activeSlotId);
  removeFromQueue(ctx);
  clearPlaceholder(ctx);
  setState(ctx, 'idle');
  ctx.url = null;
  ctx.openUrl = null;
  ctx.loading = null;
  ctx.pendingUnload = false;
  enqueueLoad(ctx, true);
}

/**
 * @param {Element} wrap
 * @param {() => string} getText
 */
function codeTools(wrap) {
  let tools = wrap.querySelector('.yacv-code-tools');
  if (!tools) {
    tools = el('div', 'yacv-code-tools');
    wrap.appendChild(tools);
  }
  return tools;
}

/**
 * @param {Element} wrap
 * @param {() => string} getText
 */
function addCopyButton(wrap, getText) {
  const btn = el('button', 'yacv-copy');
  btn.type = 'button';
  btn.textContent = 'Copy';
  btn.title = 'Copy code';
  btn.setAttribute('aria-label', 'Copy code');
  btn.addEventListener('click', async () => {
    try {
      await copyText(getText());
      btn.textContent = 'Copied!';
    } catch {
      btn.textContent = 'Copy failed';
    }
    setTimeout(() => {
      btn.textContent = 'Copy';
    }, 1400);
  });
  codeTools(wrap).appendChild(btn);
}

/**
 * @param {Element} wrap
 * @param {EmbedContext} ctx
 */
function addEditButton(wrap, ctx) {
  if (!ctx.editable || !ctx.hasCode) return;
  if (wrap.querySelector('.yacv-code-edit')) return;
  const btn = el('button', 'yacv-copy yacv-code-edit');
  btn.type = 'button';
  btn.textContent = 'Edit';
  btn.title = 'Edit and run this code';
  btn.setAttribute('aria-label', 'Edit code');
  btn.addEventListener('click', () => void openInlineEditor(ctx));
  codeTools(wrap).appendChild(btn);
}

/**
 * @param {EmbedContext} ctx
 * @param {Object} options
 * @param {string} [options.text]
 * @param {boolean} [options.spinner]
 * @param {boolean} [options.error]
 * @param {{ label: string, onClick: () => void }} [options.button]
 */
function showPlaceholder(ctx, { text, spinner, error, button }) {
  clearPlaceholder(ctx);
  const placeholder = el('div', 'yacv-placeholder');
  if (spinner) placeholder.appendChild(el('div', 'yacv-spinner'));
  if (text) {
    const p = el('p', error ? 'yacv-error' : undefined);
    p.textContent = text;
    placeholder.appendChild(p);
  }
  if (button) {
    const btn = el('button', 'yacv-btn');
    btn.type = 'button';
    btn.textContent = button.label;
    btn.addEventListener('click', button.onClick);
    placeholder.appendChild(btn);
  }
  ctx.stage.appendChild(placeholder);
  ctx.placeholder = placeholder;
}

/**
 * @param {EmbedContext} ctx
 */
function clearPlaceholder(ctx) {
  if (ctx.placeholder) {
    ctx.placeholder.remove();
    ctx.placeholder = null;
  }
}

/**
 * @param {EmbedContext} ctx
 * @param {unknown} err
 */
function showErrorInStage(ctx, err) {
  showPlaceholder(ctx, { text: describeError(err), error: true });
}

/**
 * @param {unknown} err
 * @returns {string}
 */
function describeError(err) {
  const message = err && typeof err === 'object' && 'message' in err ? String(err.message) : String(err);
  return message || 'Unknown error';
}

/**
 * @param {EmbedContext} ctx
 * @param {string} state
 */
function setState(ctx, state) {
  ctx.state = state;
  ctx.container.setAttribute('data-yacv-state', state);
}

/**
 * @returns {Element}
 */
function el(tag, className) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  return node;
}

/**
 * @param {string} path
 * @returns {SVGElement}
 */
function icon(path) {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('class', 'yacv-icon');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('aria-hidden', 'true');
  const p = document.createElementNS('http://www.w3.org/2000/svg', 'path');
  p.setAttribute('d', path);
  svg.appendChild(p);
  return svg;
}

/**
 * Reads all attributes of an element, normalizing names and valueless
 * attributes (which become `true`).
 *
 * @param {Element} element
 * @returns {Record<string, string | true>}
 */
function elementAttrs(element) {
  /** @type {Record<string, string | true>} */
  const attrs = {};
  for (const attr of Array.from(element.attributes)) {
    const key = normalizeKey(attr.name);
    if (!key || key === 'datayacvprocessed') continue;
    const value = attr.value == null ? '' : attr.value;
    attrs[key] = value === '' ? true : value;
  }
  return attrs;
}

/**
 * @param {Record<string, unknown>} attrs
 * @param {string[]} keys
 * @returns {unknown}
 */
function pick(attrs, ...keys) {
  for (const key of keys) {
    if (attrs && Object.prototype.hasOwnProperty.call(attrs, key)) return attrs[key];
  }
  return undefined;
}

/**
 * @param {unknown} value
 * @returns {string}
 */
function stringAttr(value) {
  if (value == null || value === true) return '';
  return String(value).trim();
}

/**
 * @param {Record<string, unknown>} attrs
 * @param {string[]} keys
 * @returns {Record<string, unknown>}
 */
function without(attrs, keys) {
  const out = {};
  for (const [key, value] of Object.entries(attrs)) {
    if (!keys.includes(key)) out[key] = value;
  }
  return out;
}

/**
 * @typedef {Object} EmbedContext
 * @property {object} vm
 * @property {import('./options.js').ResolvedOptions} options
 * @property {Record<string, any>} attrs
 * @property {string | ((src: string) => string)} base
 * @property {string} viewer
 * @property {string} openViewer
 * @property {string[]} models
 * @property {HTMLElement} container
 * @property {HTMLElement} toolbar
 * @property {HTMLElement} titleEl
 * @property {HTMLElement} actions
 * @property {HTMLElement} stage
 * @property {string} state
 * @property {string | null} url
 * @property {string | null} openUrl
 * @property {HTMLIFrameElement | null} iframe
 * @property {Promise<EmbedContext> | null} loading
 * @property {string | null} inlineCode
 * @property {string | null} codeUrl
 * @property {string | null} fetchedCode
 * @property {Promise<string | null> | null} codePromise
 * @property {HTMLElement | null} codeWrap
 * @property {HTMLButtonElement | null} codeBtn
 * @property {boolean} showCode
 * @property {HTMLElement | null} placeholder
 * @property {string} title
 * @property {string} version
 * @property {boolean} hasCode
 * @property {boolean} live
 * @property {boolean} autoLoad
 * @property {boolean} cache
 * @property {boolean} lazy
 * @property {boolean} chrome
 * @property {ReturnType<typeof setTimeout> | null} timer
 * @property {boolean} queued
 * @property {boolean} priority
 * @property {Promise<void> | null} startPromise
 * @property {(() => void) | null} resolveStart
 * @property {boolean} slotHeld
 * @property {number | null} activeSlotId
 * @property {number} slotSeq
 * @property {boolean} liveSlotHeld
 * @property {ReturnType<typeof setTimeout> | null} liveTimer
 * @property {boolean} pendingUnload
 */
