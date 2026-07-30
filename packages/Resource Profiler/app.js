;(function () {
  'use strict';

  var fs = require('fs');
  var path = require('path');
  var electronModule = null;
  var clipboard = null;

  try {
    electronModule = require('electron');
    clipboard = electronModule.clipboard || (electronModule.remote && electronModule.remote.clipboard) || null;
  } catch (error) {
    electronModule = null;
    clipboard = null;
  }

  var probeSource = fs.readFileSync(path.join(__dirname, 'runtime-profiler.js'), 'utf8');
  var BUTTON_COOLDOWN_MS = 2000;
  var projectSettings = readProjectSettings();
  var state = {
    injected: false,
    current: null,
    snapshotA: null,
    snapshotB: null,
    diff: null,
    logs: [],
    maxLogs: 500,
    logSeq: 0,
    lastDeviceLogKey: '',
    lastStatusLogKey: '',
    debuggerAttached: false,
    debuggerContexts: [],
    debuggerFrames: [],
    debuggerTargets: [],
    debuggerSessions: {},
    debuggerPending: {},
    debuggerRequestSeq: 0,
    tableRows: [],
    tableRenderLimit: 0,
    logPanelHeight: 140,
    logResize: null,
    checkMode: '',
    prefabRefHistory: {},
    view: 'current',
    sortKey: 'refCount',
    sortDir: -1,
    device: {
      width: projectSettings.width,
      height: projectSettings.height
    },
    display: {
      mode: 'view',
      scale: 1
    }
  };
  var el = {};

  document.addEventListener('DOMContentLoaded', init);

  function init() {
    bindElements();
    bindEvents();
    restoreUrl();
    restoreDisplaySettings();
    restoreDevice();
    restoreLogPanelHeight();
    addLog('info', 'Profiler initialized.', {
      projectSettings: projectSettings,
      url: el.urlInput.value,
      device: state.device,
      display: state.display
    });
    render();
  }

  function bindElements() {
    el.status = document.getElementById('status');
    el.urlInput = document.getElementById('urlInput');
    el.openBtn = document.getElementById('openBtn');
    el.injectBtn = document.getElementById('injectBtn');
    el.refreshBtn = document.getElementById('refreshBtn');
    el.snapshotABtn = document.getElementById('snapshotABtn');
    el.snapshotBBtn = document.getElementById('snapshotBBtn');
    el.compareBtn = document.getElementById('compareBtn');
    el.exportBtn = document.getElementById('exportBtn');
    el.reloadGameBtn = document.getElementById('reloadGameBtn');
    el.deviceWidth = document.getElementById('deviceWidth');
    el.deviceHeight = document.getElementById('deviceHeight');
    el.swapDeviceBtn = document.getElementById('swapDeviceBtn');
    el.projectSizeBtn = document.getElementById('projectSizeBtn');
    el.fitModeSelect = document.getElementById('fitModeSelect');
    el.pauseGameBtn = document.getElementById('pauseGameBtn');
    el.resumeGameBtn = document.getElementById('resumeGameBtn');
    el.diagnoseBtn = document.getElementById('diagnoseBtn');
    el.gameStage = document.getElementById('gameStage');
    el.deviceShell = document.getElementById('deviceShell');
    el.deviceFrame = document.getElementById('deviceFrame');
    el.gameView = document.getElementById('gameView');
    el.gameHint = document.getElementById('gameHint');
    el.copyLogBtn = document.getElementById('copyLogBtn');
    el.clearLogBtn = document.getElementById('clearLogBtn');
    el.logOutput = document.getElementById('logOutput');
    el.summary = document.getElementById('summary');
    el.diffSummary = document.getElementById('diffSummary');
    el.dataBody = document.getElementById('dataBody');
    el.tableWrap = document.querySelector('.table-wrap');
    el.logSplitter = document.getElementById('logSplitter');
    el.assetRows = document.getElementById('assetRows');
    el.rowCount = document.getElementById('rowCount');
    el.searchInput = document.getElementById('searchInput');
    el.typeFilter = document.getElementById('typeFilter');
    el.refFilter = document.getElementById('refFilter');
    el.checkImageBtn = document.getElementById('checkImageBtn');
    el.tabs = Array.prototype.slice.call(document.querySelectorAll('.tab'));
    el.headers = Array.prototype.slice.call(document.querySelectorAll('th[data-sort]'));
  }

  function bindEvents() {
    document.addEventListener('click', guardButtonClick, true);
    el.openBtn.addEventListener('click', openGame);
    if (el.injectBtn) {
      el.injectBtn.addEventListener('click', function () {
        injectProbe().then(function () {
          setStatus('Probe injected.', 'ok');
        }).catch(showError);
      });
    }
    el.refreshBtn.addEventListener('click', refreshCurrent);
    el.snapshotABtn.addEventListener('click', function () {
      takeSnapshot('snapshotA');
    });
    el.snapshotBBtn.addEventListener('click', function () {
      takeSnapshot('snapshotB');
    });
    el.compareBtn.addEventListener('click', compareSnapshots);
    if (el.exportBtn) {
      el.exportBtn.addEventListener('click', exportData);
    }
    el.reloadGameBtn.addEventListener('click', function () {
      addLog('info', 'Reload requested.');
      if (isWebViewElement() && el.gameView.reload) {
        el.gameView.reload();
      } else if (el.gameView) {
        el.gameView.src = el.urlInput.value;
      }
    });
    el.deviceWidth.addEventListener('change', updateDeviceFromInputs);
    el.deviceHeight.addEventListener('change', updateDeviceFromInputs);
    el.deviceWidth.addEventListener('blur', updateDeviceFromInputs);
    el.deviceHeight.addEventListener('blur', updateDeviceFromInputs);
    el.swapDeviceBtn.addEventListener('click', function () {
      var width = state.device.width;
      state.device.width = state.device.height;
      state.device.height = width;
      syncDeviceInputs();
      saveDeviceSettings();
      addLog('info', 'Device swapped.', {
        width: state.device.width,
        height: state.device.height
      });
      applyDeviceSize(true);
    });
    el.projectSizeBtn.addEventListener('click', function () {
      state.device.width = projectSettings.width;
      state.device.height = projectSettings.height;
      syncDeviceInputs();
      saveDeviceSettings();
      addLog('info', 'Device reset to project size.', {
        width: state.device.width,
        height: state.device.height
      });
      applyDeviceSize(true);
    });
    el.fitModeSelect.addEventListener('change', function () {
      state.display.mode = validDisplayMode(el.fitModeSelect.value) ? el.fitModeSelect.value : 'view';
      saveDisplaySettings();
      addLog('info', 'Display mode changed.', {
        mode: state.display.mode
      });
      applyDeviceSize(false);
    });
    el.pauseGameBtn.addEventListener('click', function () {
      setGamePaused(true).catch(showError);
    });
    el.resumeGameBtn.addEventListener('click', function () {
      setGamePaused(false).catch(showError);
    });
    el.diagnoseBtn.addEventListener('click', runDiagnostics);
    el.copyLogBtn.addEventListener('click', copyLogs);
    el.clearLogBtn.addEventListener('click', clearLogs);
    el.summary.addEventListener('click', onSummaryClick);
    if (el.checkImageBtn) {
      el.checkImageBtn.addEventListener('click', toggleCheckImageFilter);
    }
    if (el.logSplitter) {
      el.logSplitter.addEventListener('mousedown', startLogResize);
    }
    if (el.tableWrap) {
      el.tableWrap.addEventListener('scroll', onTableScroll);
    }

    el.searchInput.addEventListener('input', renderTable);
    el.typeFilter.addEventListener('change', renderTable);
    el.refFilter.addEventListener('change', renderTable);

    el.tabs.forEach(function (button) {
      button.addEventListener('click', function () {
        state.view = button.getAttribute('data-view');
        if (state.view !== 'diff') {
          state.checkMode = '';
        }
        render();
      });
    });

    el.headers.forEach(function (header) {
      header.addEventListener('click', function () {
        var key = header.getAttribute('data-sort');
        if (state.sortKey === key) {
          state.sortDir *= -1;
        } else {
          state.sortKey = key;
          state.sortDir = key === 'name' || key === 'type' || key === 'bundle' || key === 'uuid' ? 1 : -1;
        }
        renderTable();
      });
    });

    el.gameView.addEventListener('did-start-loading', function () {
      state.injected = false;
      clearPrefabRefHistory();
      addLog('info', 'WebView did-start-loading.', getHostViewportMetrics());
      setStatus('Loading game...', 'warn');
    });

    el.gameView.addEventListener('did-finish-load', function () {
      state.injected = false;
      addLog('info', 'WebView did-finish-load.', getHostViewportMetrics());
      applyDeviceSize(false);
      applyGameViewportWithRetry(40, 250);
      injectProbe().then(function () {
        return refreshCurrentWithRetry(40, 500);
      }).catch(function (error) {
        setStatus(error.message || String(error), 'warn');
      });
    });

    el.gameView.addEventListener('did-fail-load', function (event) {
      if (event && event.errorCode === -3) {
        return;
      }
      addLog('error', 'WebView did-fail-load.', normalizeEvent(event));
      setStatus('Game load failed: ' + (event && event.errorDescription || 'unknown'), 'error');
    });

    el.gameView.addEventListener('crashed', function () {
      state.injected = false;
      addLog('error', 'Game WebView crashed.');
      setStatus('Game WebView crashed.', 'error');
    });

    el.gameView.addEventListener('dom-ready', function () {
      addLog('info', 'WebView dom-ready.', getHostViewportMetrics());
      applyDeviceSize(false);
      applyGameViewportWithRetry(12, 250);
    });

    el.gameView.addEventListener('console-message', function (event) {
      if (!event || (event.level !== 2 && event.level !== 3)) {
        return;
      }
      addLog(event.level === 3 ? 'error' : 'warn', 'Guest console: ' + (event.message || ''), {
        level: event.level,
        line: event.line,
        sourceId: event.sourceId
      });
    });

    el.gameView.addEventListener('load', function () {
      state.injected = false;
      state.debuggerContexts = [];
      state.debuggerFrames = [];
      state.debuggerTargets = [];
      state.debuggerSessions = {};
      addLog('info', 'IFrame load.', getHostViewportMetrics());
      applyDeviceSize(false);
      installGuestLogBridgeWithRetry(20, 250);
      applyGameViewportWithRetry(40, 250);
      injectProbe().then(function () {
        return refreshCurrentWithRetry(40, 500);
      }).catch(function (error) {
        setStatus(error.message || String(error), 'warn');
      });
    });

    window.addEventListener('message', function (event) {
      var data = event && event.data;
      if (!data || !data.__ResourceProfilerMessage) {
        return;
      }

      if (data.type === 'console') {
        if (data.level !== 'warn' && data.level !== 'error') {
          return;
        }
        addLog(data.level === 'error' ? 'error' : 'warn', 'Guest console: ' + data.message, data.detail);
      } else if (data.type === 'error') {
        addLog('error', 'Guest runtime error: ' + data.message, data.detail);
      }
    });

    window.addEventListener('resize', function () {
      applyDeviceSize(false);
      applyLogPanelHeight();
    });
    window.addEventListener('mousemove', onLogResizeMove);
    window.addEventListener('mouseup', stopLogResize);
  }

  function guardButtonClick(event) {
    var button = event && event.target && event.target.closest ? event.target.closest('button') : null;
    var now = Date.now();
    var nextAllowedAt;

    if (!button || button.disabled || !document.body.contains(button)) {
      return;
    }

    nextAllowedAt = parseInt(button.getAttribute('data-next-click-at') || '0', 10);
    if (nextAllowedAt > now) {
      event.preventDefault();
      event.stopPropagation();
      event.stopImmediatePropagation();
      setStatus('请稍后，正在处理', 'warn');
      return;
    }

    button.setAttribute('data-next-click-at', String(now + BUTTON_COOLDOWN_MS));
  }

  function normalizeEvent(event) {
    if (!event) {
      return null;
    }

    var result = {};
    Object.keys(event).forEach(function (key) {
      var value = event[key];
      if (typeof value !== 'function') {
        result[key] = value;
      }
    });
    return result;
  }

  function restoreUrl() {
    try {
      var lastUrl = localStorage.getItem('resource-profiler.url');
      if (lastUrl) {
        el.urlInput.value = lastUrl;
      } else if (projectSettings.previewPort) {
        el.urlInput.value = 'http://localhost:' + projectSettings.previewPort + '/';
      }
    } catch (error) {
      if (projectSettings.previewPort) {
        el.urlInput.value = 'http://localhost:' + projectSettings.previewPort + '/';
      }
    }
  }

  function restoreDevice() {
    var saved = null;

    try {
      saved = JSON.parse(localStorage.getItem('resource-profiler.device') || 'null');
    } catch (error) {
      saved = null;
    }

    if (saved && validSize(saved.width, saved.height)) {
      state.device.width = toDeviceInt(saved.width, projectSettings.width);
      state.device.height = toDeviceInt(saved.height, projectSettings.height);
    }

    syncDeviceInputs();
    applyDeviceSize(false);
    addLog('info', 'Device restored.', {
      width: state.device.width,
      height: state.device.height,
      fromLocalStorage: !!saved
    });
  }

  function restoreDisplaySettings() {
    var saved = null;

    try {
      saved = JSON.parse(localStorage.getItem('resource-profiler.display') || 'null');
    } catch (error) {
      saved = null;
    }

    if (saved && validDisplayMode(saved.mode)) {
      state.display.mode = saved.mode;
    } else if (saved && typeof saved.fitWidth === 'boolean') {
      state.display.mode = saved.fitWidth ? 'view' : 'none';
    }

    if (el.fitModeSelect) {
      el.fitModeSelect.value = state.display.mode;
    }
  }

  function restoreLogPanelHeight() {
    var saved = 0;

    try {
      saved = parseInt(localStorage.getItem('resource-profiler.log-height') || '', 10);
    } catch (error) {
      saved = 0;
    }

    if (saved > 0) {
      state.logPanelHeight = saved;
    }
    applyLogPanelHeight();
  }

  function openGame() {
    var url = (el.urlInput.value || '').trim();
    if (!url) {
      url = 'http://localhost:7456/';
      el.urlInput.value = url;
    }

    try {
      localStorage.setItem('resource-profiler.url', url);
    } catch (error) {
    }

    state.injected = false;
    addLog('info', 'Opening game URL.', {
      url: url,
      device: state.device
    });
    setStatus('Opening ' + url, 'warn');
    el.gameView.src = url;
  }

  function readProjectSettings() {
    var fallback = {
      width: 750,
      height: 1334,
      previewPort: 7456,
      source: 'fallback'
    };
    var settingsPath = path.resolve(__dirname, '..', '..', 'settings', 'project.json');

    try {
      var json = JSON.parse(fs.readFileSync(settingsPath, 'utf8'));
      var width = toDeviceInt(json['design-resolution-width'], 0);
      var height = toDeviceInt(json['design-resolution-height'], 0);
      var simulator = json['simulator-resolution'] || {};

      if (!width || !height) {
        width = toDeviceInt(simulator.width, fallback.width);
        height = toDeviceInt(simulator.height, fallback.height);
      }

      return {
        width: width || fallback.width,
        height: height || fallback.height,
        previewPort: toDeviceInt(json['preview-port'], fallback.previewPort),
        fitWidth: !!json['fit-width'],
        fitHeight: !!json['fit-height'],
        source: 'settings/project.json'
      };
    } catch (error) {
      return fallback;
    }
  }

  function updateDeviceFromInputs() {
    var width = toDeviceInt(el.deviceWidth.value, state.device.width);
    var height = toDeviceInt(el.deviceHeight.value, state.device.height);

    if (!validSize(width, height)) {
      syncDeviceInputs();
      return;
    }

    state.device.width = width;
    state.device.height = height;
    syncDeviceInputs();
    saveDeviceSettings();
    addLog('info', 'Device updated from inputs.', {
      width: width,
      height: height
    });
    applyDeviceSize(true);
  }

  function syncDeviceInputs() {
    el.deviceWidth.value = state.device.width;
    el.deviceHeight.value = state.device.height;
  }

  function applyLogPanelHeight() {
    state.logPanelHeight = clampLogPanelHeight(state.logPanelHeight);
    if (el.dataBody) {
      el.dataBody.style.setProperty('--log-panel-height', state.logPanelHeight + 'px');
    }
  }

  function saveLogPanelHeight() {
    try {
      localStorage.setItem('resource-profiler.log-height', String(state.logPanelHeight));
    } catch (error) {
    }
  }

  function startLogResize(event) {
    if (!el.dataBody) {
      return;
    }

    event.preventDefault();
    state.logResize = {
      startY: event.clientY,
      startHeight: state.logPanelHeight
    };
    document.body.classList.add('is-resizing-log');
  }

  function onLogResizeMove(event) {
    if (!state.logResize) {
      return;
    }

    state.logPanelHeight = clampLogPanelHeight(state.logResize.startHeight - (event.clientY - state.logResize.startY));
    applyLogPanelHeight();
  }

  function stopLogResize() {
    if (!state.logResize) {
      return;
    }

    state.logResize = null;
    document.body.classList.remove('is-resizing-log');
    saveLogPanelHeight();
  }

  function clampLogPanelHeight(height) {
    var bodyHeight = el.dataBody ? el.dataBody.clientHeight : 0;
    var minHeight = 96;
    var maxHeight = bodyHeight > 0 ? Math.max(minHeight, bodyHeight - 180) : 240;

    return Math.max(minHeight, Math.min(maxHeight, height || minHeight));
  }

  function isWebViewElement() {
    return !!(el.gameView && el.gameView.tagName && el.gameView.tagName.toLowerCase() === 'webview');
  }

  function applyDeviceSize(notifyResize) {
    if (!el.deviceFrame || !el.deviceShell || !el.gameView) {
      return;
    }

    var width = state.device.width;
    var height = state.device.height;
    var scale = getDisplayScale(width, height);
    var shellWidth = Math.max(1, Math.ceil(width * scale));
    var shellHeight = Math.max(1, Math.ceil(height * scale));

    state.display.scale = scale;
    if (el.gameStage.classList) {
      el.gameStage.classList.toggle('fit-view', state.display.mode === 'view');
    }
    el.deviceShell.style.width = shellWidth + 'px';
    el.deviceShell.style.height = shellHeight + 'px';
    el.deviceFrame.style.width = width + 'px';
    el.deviceFrame.style.height = height + 'px';
    el.deviceFrame.style.transform = scale === 1 ? '' : 'scale(' + scale + ')';
    el.gameView.style.width = width + 'px';
    el.gameView.style.height = height + 'px';
    el.gameView.setAttribute('width', String(width));
    el.gameView.setAttribute('height', String(height));
    el.gameView.setAttribute('minwidth', String(width));
    el.gameView.setAttribute('minheight', String(height));
    el.gameView.setAttribute('maxwidth', String(width));
    el.gameView.setAttribute('maxheight', String(height));
    el.gameHint.textContent = 'Device: ' + width + ' x ' + height
      + ' | Display: ' + formatScalePercent(scale) + ' ' + formatDisplayMode(state.display.mode)
      + ' | Project: ' + projectSettings.width + ' x ' + projectSettings.height
      + ' | URL port: ' + projectSettings.previewPort;
    var webContentsResult = applyWebContentsSize(width, height);
    var logKey = width + 'x' + height + ':' + scale + ':' + state.display.mode + ':' + JSON.stringify(webContentsResult);

    if (notifyResize || state.lastDeviceLogKey !== logKey) {
      state.lastDeviceLogKey = logKey;
      addLog('debug', 'Applied host runtime size.', {
        width: width,
        height: height,
        displayScale: scale,
        displayMode: state.display.mode,
        host: getHostViewportMetrics(),
        webContents: webContentsResult,
        note: 'Display scale is host-side only; runtime device size stays unchanged.'
      });
    }

    if (notifyResize) {
      applyGameViewport().catch(function () {
        notifyGameResize();
      });
    }
  }

  function getDisplayScale(width, height) {
    if (state.display.mode === 'none' || !el.gameStage) {
      return 1;
    }

    var stageWidth = el.gameStage.clientWidth || 0;
    var stageHeight = el.gameStage.clientHeight || 0;
    var paddingLeft = 0;
    var paddingRight = 0;
    var paddingTop = 0;
    var paddingBottom = 0;

    try {
      var style = window.getComputedStyle(el.gameStage);
      paddingLeft = parseFloat(style.paddingLeft) || 0;
      paddingRight = parseFloat(style.paddingRight) || 0;
      paddingTop = parseFloat(style.paddingTop) || 0;
      paddingBottom = parseFloat(style.paddingBottom) || 0;
    } catch (error) {
    }

    var availableWidth = stageWidth - paddingLeft - paddingRight;
    var availableHeight = stageHeight - paddingTop - paddingBottom;
    if (!availableWidth || availableWidth <= 0 || !width) {
      return 1;
    }

    var widthScale = availableWidth / width;
    var heightScale = availableHeight > 0 && height ? availableHeight / height : widthScale;
    var scale = state.display.mode === 'view' ? Math.min(widthScale, heightScale) : widthScale;

    return Math.max(0.05, Math.min(1, scale));
  }

  function applyWebContentsSize(width, height) {
    var webContents = null;
    var result = {
      runtimeElement: isWebViewElement() ? 'webview' : 'iframe',
      webViewSetZoomFactor: false,
      hasGetWebContents: false,
      hasWebContents: false,
      webContentsSetZoomFactor: false,
      setSize: false,
      disableDeviceEmulation: false,
      errors: []
    };

    if (!isWebViewElement()) {
      return result;
    }

    try {
      if (typeof el.gameView.setZoomFactor === 'function') {
        el.gameView.setZoomFactor(1);
        result.webViewSetZoomFactor = true;
      }
    } catch (error) {
      result.errors.push('webView.setZoomFactor: ' + errorToString(error));
    }

    try {
      if (typeof el.gameView.getWebContents === 'function') {
        result.hasGetWebContents = true;
        webContents = el.gameView.getWebContents();
      }
    } catch (error) {
      result.errors.push('webView.getWebContents: ' + errorToString(error));
      webContents = null;
    }

    if (!webContents) {
      return result;
    }
    result.hasWebContents = true;

    try {
      if (typeof webContents.setZoomFactor === 'function') {
        webContents.setZoomFactor(1);
        result.webContentsSetZoomFactor = true;
      }
    } catch (error) {
      result.errors.push('webContents.setZoomFactor: ' + errorToString(error));
    }

    try {
      if (typeof webContents.setSize === 'function') {
        webContents.setSize({
          normal: {
            width: width,
            height: height
          }
        });
        result.setSize = true;
      }
    } catch (error) {
      result.errors.push('webContents.setSize: ' + errorToString(error));
    }

    try {
      if (typeof webContents.disableDeviceEmulation === 'function') {
        webContents.disableDeviceEmulation();
        result.disableDeviceEmulation = true;
      }
    } catch (error) {
      result.errors.push('webContents.disableDeviceEmulation: ' + errorToString(error));
    }

    return result;
  }

  function applyGameViewportWithRetry(attempts, delayMs) {
    return applyGameViewport().catch(function (error) {
      if (attempts <= 1) {
        return null;
      }

      if (attempts === 40 || attempts <= 3) {
        addLog('warn', 'Apply guest viewport failed, retrying.', {
          attemptsLeft: attempts - 1,
          error: errorToString(error)
        });
      }

      return delay(delayMs).then(function () {
        return applyGameViewportWithRetry(attempts - 1, delayMs);
      });
    });
  }

  function applyGameViewport() {
    return executeInGame(buildViewportScript(state.device.width, state.device.height)).then(function (metrics) {
      if (metrics && metrics.ok) {
        el.gameHint.textContent = formatViewportHint(metrics);
        addLog('info', 'Guest viewport applied.', metrics);
      }
      return metrics;
    }).catch(function (error) {
      addLog('warn', 'Guest viewport apply failed.', {
        error: errorToString(error),
        host: getHostViewportMetrics()
      });
      throw error;
    });
  }

  function installGuestLogBridgeWithRetry(attempts, delayMs) {
    return installGuestLogBridge().catch(function (error) {
      if (attempts <= 1) {
        addLog('warn', 'Guest log bridge install failed.', {
          error: errorToString(error)
        });
        return null;
      }

      return delay(delayMs).then(function () {
        return installGuestLogBridgeWithRetry(attempts - 1, delayMs);
      });
    });
  }

  function installGuestLogBridge() {
    return executeInGame([
      '(function () {',
      'if (window.__ResourceProfilerConsoleBridge) return true;',
      'window.__ResourceProfilerConsoleBridge = true;',
      'function normalizeArg(arg) {',
      '  if (arg === undefined) return "undefined";',
      '  if (arg === null) return "null";',
      '  if (typeof arg === "string") return arg;',
      '  try { return JSON.stringify(arg); } catch (error) { return String(arg); }',
      '}',
      'function send(type, level, message, detail) {',
      '  try {',
      '    parent.postMessage({',
      '      __ResourceProfilerMessage: true,',
      '      type: type,',
      '      level: level,',
      '      message: message,',
      '      detail: detail || null',
      '    }, "*");',
      '  } catch (error) {}',
      '}',
      '["log", "info", "warn", "error", "debug"].forEach(function (level) {',
      '  var original = console[level];',
      '  if (typeof original !== "function") return;',
      '  console[level] = function () {',
      '    var args = Array.prototype.slice.call(arguments);',
      '    send("console", level, args.map(normalizeArg).join(" "), { count: args.length });',
      '    return original.apply(console, args);',
      '  };',
      '});',
      'window.addEventListener("error", function (event) {',
      '  send("error", "error", event.message || "Script error", {',
      '    filename: event.filename,',
      '    lineno: event.lineno,',
      '    colno: event.colno',
      '  });',
      '});',
      'window.addEventListener("unhandledrejection", function (event) {',
      '  send("error", "error", "Unhandled rejection", { reason: normalizeArg(event.reason) });',
      '});',
      'return true;',
      '})();'
    ].join('\n')).then(function () {
      addLog('info', 'Guest log bridge installed.');
      return true;
    });
  }

  function buildViewportScript(width, height) {
    return [
      '(function (width, height) {',
      'function px(value) { return value + "px"; }',
      'function applySize(element) {',
      '  if (!element || !element.style) return;',
      '  element.style.width = px(width);',
      '  element.style.height = px(height);',
      '  element.style.minWidth = px(width);',
      '  element.style.minHeight = px(height);',
      '  element.style.maxWidth = "none";',
      '  element.style.maxHeight = "none";',
      '  element.style.margin = "0";',
      '  element.style.padding = "0";',
      '  element.style.transform = "none";',
      '  element.style.zoom = "1";',
      '}',
      'function applyCanvasSize() {',
      '  Array.prototype.forEach.call(document.querySelectorAll("canvas"), function (canvas) {',
      '    applySize(canvas);',
      '    canvas.width = width;',
      '    canvas.height = height;',
      '  });',
      '}',
      'document.documentElement.style.margin = "0";',
      'document.documentElement.style.padding = "0";',
      'document.documentElement.style.width = px(width);',
      'document.documentElement.style.height = px(height);',
      'document.body.style.margin = "0";',
      'document.body.style.padding = "0";',
      'document.body.style.width = px(width);',
      'document.body.style.height = px(height);',
      'document.body.style.overflow = "hidden";',
      '["GameDiv", "Cocos2dGameContainer", "GameCanvas"].forEach(function (id) {',
      '  applySize(document.getElementById(id));',
      '});',
      'applyCanvasSize();',
      'if (window.cc && cc.view) {',
      '  try { cc.view.resizeWithBrowserSize(false); } catch (error) {}',
      '  try { cc.view.enableRetina(false); } catch (error) {}',
      '  try { cc.view.setFrameSize(width, height); } catch (error) {}',
      '  try { if (cc.view._resizeEvent) cc.view._resizeEvent(); } catch (error) {}',
      '}',
      'applyCanvasSize();',
      'var event;',
      'if (typeof Event === "function") {',
      '  event = new Event("resize");',
      '} else {',
      '  event = document.createEvent("Event");',
      '  event.initEvent("resize", true, true);',
      '}',
      'window.dispatchEvent(event);',
      'var canvas = document.querySelector("canvas");',
      'return {',
      '  ok: true,',
      '  targetWidth: width,',
      '  targetHeight: height,',
      '  innerWidth: window.innerWidth,',
      '  innerHeight: window.innerHeight,',
      '  devicePixelRatio: window.devicePixelRatio || 1,',
      '  canvasWidth: canvas ? canvas.width : 0,',
      '  canvasHeight: canvas ? canvas.height : 0,',
      '  canvasCssWidth: canvas ? Math.round(canvas.getBoundingClientRect().width) : 0,',
      '  canvasCssHeight: canvas ? Math.round(canvas.getBoundingClientRect().height) : 0,',
      '  hasCc: !!window.cc,',
      '  hasView: !!(window.cc && cc.view),',
      '  hasAssetManager: !!(window.cc && cc.assetManager && cc.assetManager.assets),',
      '  projectWidth: ' + JSON.stringify(projectSettings.width) + ',',
      '  projectHeight: ' + JSON.stringify(projectSettings.height) + ',',
      '  previewPort: ' + JSON.stringify(projectSettings.previewPort),
      '};',
      '})(' + JSON.stringify(width) + ', ' + JSON.stringify(height) + ');'
    ].join('\n');
  }

  function formatViewportHint(metrics) {
    return 'Device: ' + metrics.targetWidth + ' x ' + metrics.targetHeight
      + ' | Display: ' + formatScalePercent(state.display.scale) + ' ' + formatDisplayMode(state.display.mode)
      + ' | inner: ' + metrics.innerWidth + ' x ' + metrics.innerHeight
      + ' | canvas: ' + metrics.canvasCssWidth + ' x ' + metrics.canvasCssHeight
      + ' / buffer ' + metrics.canvasWidth + ' x ' + metrics.canvasHeight
      + ' | dpr: ' + metrics.devicePixelRatio
      + ' | Project: ' + metrics.projectWidth + ' x ' + metrics.projectHeight
      + ' | URL port: ' + metrics.previewPort;
  }

  function runDiagnostics() {
    addLog('info', 'Diagnostics started.', {
      hostBefore: getHostViewportMetrics(),
      device: state.device
    });
    setStatus('Running diagnostics...', 'warn');
    applyDeviceSize(true);

    applyGameViewport().then(function () {
      return executeInGame(buildDiagnosticsScript());
    }).then(function (metrics) {
      addLog('info', 'Diagnostics result.', {
        hostAfter: getHostViewportMetrics(),
        guest: metrics
      });
      setStatus('Diagnostics completed.', 'ok');
    }).catch(function (error) {
      addLog('error', 'Diagnostics failed.', {
        error: errorToString(error),
        host: getHostViewportMetrics()
      });
      setStatus('Diagnostics failed: ' + errorToString(error), 'error');
    });
  }

  function buildDiagnosticsScript() {
    return [
      '(function () {',
      'function rect(element) {',
      '  if (!element || !element.getBoundingClientRect) return null;',
      '  var r = element.getBoundingClientRect();',
      '  return { left: Math.round(r.left), top: Math.round(r.top), width: Math.round(r.width), height: Math.round(r.height) };',
      '}',
      'function elementInfo(selector) {',
      '  var element = selector.charAt(0) === "#" ? document.getElementById(selector.slice(1)) : document.querySelector(selector);',
      '  return {',
      '    exists: !!element,',
      '    rect: rect(element),',
      '    clientWidth: element ? element.clientWidth : 0,',
      '    clientHeight: element ? element.clientHeight : 0,',
      '    offsetWidth: element ? element.offsetWidth : 0,',
      '    offsetHeight: element ? element.offsetHeight : 0,',
      '    width: element ? element.width || 0 : 0,',
      '    height: element ? element.height || 0 : 0,',
      '    styleWidth: element && element.style ? element.style.width : "",',
      '    styleHeight: element && element.style ? element.style.height : ""',
      '  };',
      '}',
      'var ccInfo = { hasCc: !!window.cc, hasView: !!(window.cc && cc.view), engine: window.cc ? cc.ENGINE_VERSION : "" };',
      'if (window.cc && cc.view) {',
      '  try { ccInfo.frameSize = cc.view.getFrameSize ? cc.view.getFrameSize() : null; } catch (error) { ccInfo.frameSizeError = String(error); }',
      '  try { ccInfo.visibleSize = cc.view.getVisibleSize ? cc.view.getVisibleSize() : null; } catch (error) { ccInfo.visibleSizeError = String(error); }',
      '  try { ccInfo.designResolutionSize = cc.view.getDesignResolutionSize ? cc.view.getDesignResolutionSize() : null; } catch (error) { ccInfo.designResolutionError = String(error); }',
      '  try { ccInfo.devicePixelRatio = cc.view.getDevicePixelRatio ? cc.view.getDevicePixelRatio() : null; } catch (error) { ccInfo.devicePixelRatioError = String(error); }',
      '}',
      'return {',
      '  href: location.href,',
      '  innerWidth: window.innerWidth,',
      '  innerHeight: window.innerHeight,',
      '  outerWidth: window.outerWidth,',
      '  outerHeight: window.outerHeight,',
      '  devicePixelRatio: window.devicePixelRatio || 1,',
      '  documentElement: elementInfo("html"),',
      '  body: elementInfo("body"),',
      '  gameDiv: elementInfo("#GameDiv"),',
      '  container: elementInfo("#Cocos2dGameContainer"),',
      '  gameCanvas: elementInfo("#GameCanvas"),',
      '  firstCanvas: elementInfo("canvas"),',
      '  canvasCount: document.querySelectorAll("canvas").length,',
      '  cc: ccInfo,',
      '  hasAssetManager: !!(window.cc && cc.assetManager && cc.assetManager.assets),',
      '  assetCount: window.cc && cc.assetManager && cc.assetManager.assets && cc.assetManager.assets.count || null,',
      '  timestamp: new Date().toISOString()',
      '};',
      '})();'
    ].join('\n');
  }

  function getHostViewportMetrics() {
    return {
      shell: getElementMetrics(el.deviceShell),
      frame: getElementMetrics(el.deviceFrame),
      webview: getElementMetrics(el.gameView),
      stage: getElementMetrics(el.gameStage),
      webviewAttributes: el.gameView ? {
        width: el.gameView.getAttribute('width'),
        height: el.gameView.getAttribute('height'),
        minwidth: el.gameView.getAttribute('minwidth'),
        minheight: el.gameView.getAttribute('minheight')
      } : null
    };
  }

  function getElementMetrics(element) {
    if (!element) {
      return null;
    }

    var rect = element.getBoundingClientRect ? element.getBoundingClientRect() : null;
    return {
      clientWidth: element.clientWidth,
      clientHeight: element.clientHeight,
      offsetWidth: element.offsetWidth,
      offsetHeight: element.offsetHeight,
      scrollWidth: element.scrollWidth,
      scrollHeight: element.scrollHeight,
      rect: rect ? {
        left: Math.round(rect.left),
        top: Math.round(rect.top),
        width: Math.round(rect.width),
        height: Math.round(rect.height)
      } : null,
      styleWidth: element.style ? element.style.width : '',
      styleHeight: element.style ? element.style.height : ''
    };
  }

  function notifyGameResize() {
    executeInGame([
      '(function () {',
      'var event;',
      'if (typeof Event === "function") {',
      '  event = new Event("resize");',
      '} else {',
      '  event = document.createEvent("Event");',
      '  event.initEvent("resize", true, true);',
      '}',
      'window.dispatchEvent(event);',
      'return true;',
      '})();'
    ].join('\n')).catch(function () {
    });
  }

  function saveDeviceSettings() {
    try {
      localStorage.setItem('resource-profiler.device', JSON.stringify({
        width: state.device.width,
        height: state.device.height
      }));
    } catch (error) {
    }
  }

  function saveDisplaySettings() {
    try {
      localStorage.setItem('resource-profiler.display', JSON.stringify({
        mode: state.display.mode
      }));
    } catch (error) {
    }
  }

  function formatScalePercent(scale) {
    return Math.round((scale || 1) * 100) + '%';
  }

  function formatDisplayMode(mode) {
    if (mode === 'view') {
      return '(View)';
    }
    if (mode === 'width') {
      return '(Width)';
    }
    return '(100%)';
  }

  function validDisplayMode(mode) {
    return mode === 'view' || mode === 'width' || mode === 'none';
  }

  function validSize(width, height) {
    return width > 0 && height > 0 && width <= 8192 && height <= 8192;
  }

  function toDeviceInt(value, fallback) {
    var number = parseInt(value, 10);
    return isFinite(number) && number > 0 ? number : fallback;
  }

  function executeInGame(code) {
    return new Promise(function (resolve, reject) {
      if (!el.gameView) {
        reject(new Error('Game runtime is not ready.'));
        return;
      }

      var settled = false;
      var timer = setTimeout(function () {
        if (!settled) {
          settled = true;
          reject(new Error('Timed out while executing code in the game WebView.'));
        }
      }, 10000);

      function done(value) {
        if (settled) {
          return;
        }
        settled = true;
        clearTimeout(timer);
        resolve(value);
      }

      function fail(error) {
        if (settled) {
          return;
        }
        settled = true;
        clearTimeout(timer);
        addLog('warn', 'executeJavaScript failed.', {
          error: errorToString(error)
        });
        reject(error);
      }

      try {
        var result;
        if (isWebViewElement() && el.gameView.executeJavaScript && el.gameView.executeJavaScript.length >= 3) {
          result = el.gameView.executeJavaScript(code, false, done);
        } else if (isWebViewElement() && el.gameView.executeJavaScript) {
          result = el.gameView.executeJavaScript(code);
        } else {
          result = executeInIframeByDebugger(code);
        }

        if (result && typeof result.then === 'function') {
          result.then(done).catch(fail);
        } else if (!isWebViewElement() || !el.gameView.executeJavaScript || el.gameView.executeJavaScript.length < 3) {
          done(result);
        }
      } catch (error) {
        fail(error);
      }
    });
  }

  function setGamePaused(paused) {
    var method = paused ? 'pause' : 'resume';

    return executeInGame([
      '(function () {',
      '  var cc = window.cc;',
      '  if (!cc || !cc.game || typeof cc.game.' + method + ' !== "function") {',
      '    throw new Error("cc.game.' + method + ' is not available.");',
      '  }',
      '  cc.game.' + method + '();',
      '  return { ok: true, paused: ' + (paused ? 'true' : 'false') + ' };',
      '})()'
    ].join('\n')).then(function () {
      setStatus(paused ? 'Game paused.' : 'Game resumed.', 'ok');
    });
  }

  function executeInIframeByDebugger(code) {
    return ensureDebuggerReady().then(function (sessionId) {
      return sendSessionDebuggerCommand(sessionId, 'Runtime.evaluate', {
        expression: code,
        awaitPromise: true,
        returnByValue: true,
        userGesture: true
      });
    }).then(function (result) {
      if (result && result.exceptionDetails) {
        throw new Error(formatDebuggerException(result.exceptionDetails));
      }

      var remoteObject = result && result.result;
      if (remoteObject && remoteObject.subtype === 'error') {
        throw new Error(remoteObject.description || remoteObject.value || 'Debugger evaluation failed.');
      }
      return remoteObject ? remoteObject.value : undefined;
    });
  }

  function ensureDebuggerReady() {
    return ensureDebuggerAttached().then(function () {
      state.debuggerContexts = [];
      state.debuggerFrames = [];
      state.debuggerTargets = [];
      state.debuggerSessions = {};
      return sendDebuggerCommand('Page.enable', {}).catch(function (error) {
        addLog('warn', 'Debugger Page.enable failed.', {
          error: errorToString(error)
        });
        return null;
      });
    }).then(function () {
      return sendDebuggerCommand('Runtime.enable', {}).catch(function (error) {
        addLog('warn', 'Debugger Runtime.enable failed.', {
          error: errorToString(error)
        });
        return null;
      });
    }).then(function () {
      return sendDebuggerCommand('Target.setDiscoverTargets', {
        discover: true
      }).catch(function (error) {
        addLog('warn', 'Debugger Target.setDiscoverTargets failed.', {
          error: errorToString(error)
        });
        return null;
      });
    }).then(function () {
      return sendDebuggerCommand('Target.setAutoAttach', {
        autoAttach: true,
        waitForDebuggerOnStart: false,
        flatten: true
      }).catch(function (error) {
        addLog('warn', 'Debugger Target.setAutoAttach failed.', {
          error: errorToString(error)
        });
        return null;
      });
    }).then(function () {
      return delay(250);
    }).then(function () {
      return refreshDebuggerFrames();
    }).then(function () {
      return refreshDebuggerTargets();
    }).then(function () {
      return ensureRuntimeTargetSession();
    });
  }

  function ensureDebuggerAttached() {
    return new Promise(function (resolve, reject) {
      var webContents = getCurrentWebContents();
      var devtools = webContents && webContents.debugger;

      if (!devtools) {
        reject(new Error('Electron debugger is unavailable for iframe runtime access.'));
        return;
      }

      if (!state.debuggerAttached) {
        try {
          if (!devtools.isAttached || !devtools.isAttached()) {
            devtools.attach('1.3');
          }
          state.debuggerAttached = true;
          devtools.on('message', onDebuggerMessage);
        } catch (error) {
          var text = errorToString(error);
          if (text.indexOf('already attached') === -1) {
            reject(error);
            return;
          }
          state.debuggerAttached = true;
        }
      }

      resolve(true);
    });
  }

  function onDebuggerMessage(event, method, params, sessionId) {
    if (method === 'Target.attachedToTarget' && params && params.sessionId) {
      state.debuggerSessions[params.sessionId] = params.targetInfo || null;
      return;
    }

    if (method === 'Target.detachedFromTarget' && params && params.sessionId) {
      delete state.debuggerSessions[params.sessionId];
      state.debuggerContexts = state.debuggerContexts.filter(function (context) {
        return context && context.__sessionId !== params.sessionId;
      });
      return;
    }

    if (method === 'Target.targetInfoChanged' && params && params.targetInfo) {
      upsertDebuggerTarget(params.targetInfo);
      return;
    }

    if (method === 'Target.receivedMessageFromTarget' && params && params.sessionId && params.message) {
      handleDebuggerSessionMessage(params.sessionId, params.message);
      return;
    }

    handleDebuggerEvent(method, params, sessionId || '');
  }

  function sendDebuggerCommand(method, params, sessionId) {
    return new Promise(function (resolve, reject) {
      var webContents = getCurrentWebContents();
      var devtools = webContents && webContents.debugger;
      var settled = false;
      var timer = null;

      if (!devtools) {
        reject(new Error('Electron debugger is unavailable.'));
        return;
      }

      function done(result) {
        if (settled) {
          return;
        }
        settled = true;
        clearTimeout(timer);
        resolve(result || {});
      }

      function fail(error) {
        if (settled) {
          return;
        }
        settled = true;
        clearTimeout(timer);
        reject(error);
      }

      timer = setTimeout(function () {
        fail(new Error('Timed out while sending debugger command: ' + method));
      }, 5000);

      try {
        if (sessionId) {
          if (devtools.sendCommand.length >= 4) {
            devtools.sendCommand(method, params || {}, sessionId, function (error, result) {
              if (error) {
                fail(error);
              } else {
                done(result);
              }
            });
            return;
          }

          var sessionResult = devtools.sendCommand(method, params || {}, sessionId);
          if (sessionResult && typeof sessionResult.then === 'function') {
            sessionResult.then(done).catch(fail);
            return;
          }
          if (sessionResult !== undefined) {
            done(sessionResult);
            return;
          }
        }

        if (devtools.sendCommand.length >= 3) {
          devtools.sendCommand(method, params || {}, function (error, result) {
            if (error) {
              fail(error);
            } else {
              done(result);
            }
          });
          return;
        }

        var result = devtools.sendCommand(method, params || {});
        if (result && typeof result.then === 'function') {
          result.then(done).catch(fail);
        } else {
          done(result);
        }
      } catch (error) {
        fail(error);
      }
    });
  }

  function sendSessionDebuggerCommand(sessionId, method, params) {
    return sendDebuggerCommand(method, params, sessionId);
  }

  function handleDebuggerSessionMessage(sessionId, message) {
    var payload = null;

    try {
      payload = JSON.parse(message);
    } catch (error) {
      addLog('warn', 'Debugger session message parse failed.', {
        sessionId: sessionId,
        error: errorToString(error)
      });
      return;
    }

    if (payload && payload.id !== undefined && payload.id !== null) {
      settleDebuggerPending(sessionId, payload);
      return;
    }

    if (payload && payload.method) {
      handleDebuggerEvent(payload.method, payload.params || null, sessionId);
    }
  }

  function settleDebuggerPending(sessionId, payload) {
    var key = sessionId + ':' + payload.id;
    var pending = state.debuggerPending[key];

    if (!pending) {
      return;
    }

    delete state.debuggerPending[key];
    if (payload.error) {
      pending.reject(new Error(payload.error.message || payload.error.code || 'Debugger session command failed.'));
      return;
    }
    pending.resolve(payload.result || {});
  }

  function handleDebuggerEvent(method, params, sessionId) {
    if (method === 'Runtime.executionContextCreated' && params && params.context) {
      params.context.__sessionId = sessionId || '';
      state.debuggerContexts.push(params.context);
      return;
    }

    if (method === 'Page.frameNavigated' && params && params.frame && sessionId) {
      upsertDebuggerSessionTarget(sessionId, params.frame);
    }
  }

  function getCurrentWebContents() {
    if (!electronModule || !electronModule.remote || !electronModule.remote.getCurrentWebContents) {
      return null;
    }
    return electronModule.remote.getCurrentWebContents();
  }

  function refreshDebuggerTargets() {
    return sendDebuggerCommand('Target.getTargets', {}).then(function (result) {
      state.debuggerTargets = result && result.targetInfos ? result.targetInfos.slice() : [];
      return state.debuggerTargets;
    }).catch(function (error) {
      state.debuggerTargets = [];
      addLog('warn', 'Debugger Target.getTargets failed.', {
        error: errorToString(error)
      });
      return [];
    });
  }

  function refreshDebuggerFrames() {
    return sendDebuggerCommand('Page.getFrameTree', {}).then(function (result) {
      state.debuggerFrames = flattenFrameTree(result && result.frameTree, []);
      return state.debuggerFrames;
    }).catch(function (error) {
      state.debuggerFrames = [];
      addLog('warn', 'Debugger Page.getFrameTree failed.', {
        error: errorToString(error)
      });
      return [];
    });
  }

  function ensureRuntimeTargetSession() {
    var sessionId = findRuntimeSessionId();
    if (sessionId) {
      return prepareRuntimeTargetSession(sessionId);
    }

    var targetInfo = findRuntimeTargetInfo();
    if (!targetInfo || !targetInfo.targetId) {
      addLog('warn', 'Runtime target not found.', {
        target: getRuntimeUrlForMatch(),
        targets: summarizeDebuggerTargets(),
        sessions: summarizeDebuggerSessions()
      });
      throw new Error('Unable to find Cocos runtime target for ' + getRuntimeUrlForMatch() + '. Check Logs for targets.');
    }

    return sendDebuggerCommand('Target.attachToTarget', {
      targetId: targetInfo.targetId,
      flatten: true
    }).then(function (result) {
      var attachedSessionId = result && result.sessionId || '';
      if (attachedSessionId) {
        state.debuggerSessions[attachedSessionId] = targetInfo;
      }
      return delay(120).then(function () {
        return prepareRuntimeTargetSession(findRuntimeSessionId() || attachedSessionId);
      });
    });
  }

  function prepareRuntimeTargetSession(sessionId) {
    if (!sessionId) {
      throw new Error('Runtime debugger session is unavailable.');
    }

    return sendSessionDebuggerCommand(sessionId, 'Page.enable', {}).catch(function (error) {
      addLog('warn', 'Runtime session Page.enable failed.', {
        sessionId: sessionId,
        error: errorToString(error)
      });
      return null;
    }).then(function () {
      return sendSessionDebuggerCommand(sessionId, 'Runtime.enable', {}).catch(function (error) {
        addLog('warn', 'Runtime session Runtime.enable failed.', {
          sessionId: sessionId,
          error: errorToString(error)
        });
        return null;
      });
    }).then(function () {
      return sessionId;
    });
  }

  function flattenFrameTree(node, out) {
    out = out || [];
    if (!node) {
      return out;
    }

    if (node.frame) {
      out.push(node.frame);
    }

    (node.childFrames || []).forEach(function (child) {
      flattenFrameTree(child, out);
    });
    return out;
  }

  function findTargetFrameId() {
    var frames = state.debuggerFrames || [];
    var frame = frames.filter(function (item) {
      return item && isTargetRuntimeUrl(item.url || '');
    }).pop();

    if (frame && frame.id) {
      return frame.id;
    }

    var contexts = state.debuggerContexts || [];
    var matched = contexts.filter(function (context) {
      var aux = context && context.auxData || {};
      return aux.frameId && isTargetRuntimeUrl(context.origin || '');
    }).pop();

    if (matched && matched.auxData) {
      return matched.auxData.frameId;
    }

    return null;
  }

  function findRuntimeTargetInfo() {
    return (state.debuggerTargets || []).filter(function (targetInfo) {
      return targetInfo && isTargetRuntimeUrl(targetInfo.url || '');
    }).pop() || null;
  }

  function findRuntimeSessionId() {
    var matched = Object.keys(state.debuggerSessions || {}).filter(function (sessionId) {
      var targetInfo = state.debuggerSessions[sessionId];
      return targetInfo && isTargetRuntimeUrl(targetInfo.url || '');
    }).pop();

    return matched || '';
  }

  function upsertDebuggerTarget(targetInfo) {
    if (!targetInfo || !targetInfo.targetId) {
      return;
    }

    var targets = state.debuggerTargets || [];
    var index = targets.findIndex(function (item) {
      return item && item.targetId === targetInfo.targetId;
    });

    if (index === -1) {
      targets.push(targetInfo);
    } else {
      targets[index] = targetInfo;
    }
    state.debuggerTargets = targets;
  }

  function upsertDebuggerSessionTarget(sessionId, frame) {
    if (!sessionId || !frame) {
      return;
    }

    var current = state.debuggerSessions[sessionId] || {};
    state.debuggerSessions[sessionId] = {
      targetId: current.targetId || frame.id || '',
      type: current.type || 'iframe',
      title: current.title || frame.name || '',
      url: frame.url || current.url || ''
    };
  }

  function summarizeDebuggerFrames() {
    return (state.debuggerFrames || []).map(function (frame) {
      return {
        id: frame.id || '',
        parentId: frame.parentId || '',
        url: frame.url || '',
        name: frame.name || '',
        mimeType: frame.mimeType || ''
      };
    });
  }

  function summarizeDebuggerContexts() {
    return (state.debuggerContexts || []).map(function (context) {
      return {
        id: context.id,
        sessionId: context.__sessionId || '',
        origin: context.origin || '',
        name: context.name || '',
        auxData: context.auxData || null
      };
    });
  }

  function summarizeDebuggerTargets() {
    return (state.debuggerTargets || []).map(function (targetInfo) {
      return {
        targetId: targetInfo.targetId || '',
        type: targetInfo.type || '',
        title: targetInfo.title || '',
        url: targetInfo.url || '',
        attached: !!targetInfo.attached
      };
    });
  }

  function summarizeDebuggerSessions() {
    return Object.keys(state.debuggerSessions || {}).map(function (sessionId) {
      var targetInfo = state.debuggerSessions[sessionId] || {};
      return {
        sessionId: sessionId,
        targetId: targetInfo.targetId || '',
        type: targetInfo.type || '',
        title: targetInfo.title || '',
        url: targetInfo.url || ''
      };
    });
  }

  function isTargetRuntimeUrl(value) {
    var target = getRuntimeUrlForMatch();
    if (!target || !value) {
      return false;
    }
    return normalizeUrlForMatch(value).indexOf(target) === 0 || target.indexOf(normalizeUrlForMatch(value)) === 0;
  }

  function getRuntimeUrlForMatch() {
    return normalizeUrlForMatch(el.gameView && el.gameView.src || el.urlInput && el.urlInput.value || '');
  }

  function normalizeUrlForMatch(value) {
    try {
      var url = new URL(value);
      return url.protocol + '//' + url.host + '/';
    } catch (error) {
      return String(value || '');
    }
  }

  function formatDebuggerException(details) {
    if (!details) {
      return 'Debugger evaluation failed.';
    }
    if (details.exception && (details.exception.description || details.exception.value)) {
      return details.exception.description || String(details.exception.value);
    }
    return details.text || 'Debugger evaluation failed.';
  }

  function injectProbe() {
    var code = [
      '(function () {',
      probeSource,
      'return !!(window.__ResourceProfilerProbe && window.__ResourceProfilerProbe.capture);',
      '})();'
    ].join('\n');

    return executeInGame(code).then(function (ok) {
      if (!ok) {
        throw new Error('Probe injection failed.');
      }
      state.injected = true;
      addLog('info', 'Probe injected.');
      return true;
    }).catch(function (error) {
      addLog('error', 'Probe injection failed.', {
        error: errorToString(error)
      });
      throw error;
    });
  }

  function ensureProbe() {
    if (state.injected) {
      return Promise.resolve(true);
    }
    return injectProbe();
  }

  function captureSnapshot(label) {
    addLog('info', 'Capture snapshot requested.', {
      label: label
    });
    return ensureProbe().then(function () {
      return applyGameViewport().catch(function () {
        return null;
      });
    }).then(function () {
      return executeInGame('window.__ResourceProfilerProbe.capture();');
    }).then(function (snapshot) {
      if (!snapshot || !snapshot.ok) {
        throw new Error(snapshot && snapshot.error || 'Snapshot failed.');
      }
      snapshot.label = label;
      addLog('info', 'Snapshot captured.', {
        label: label,
        total: snapshot.summary && snapshot.summary.total,
        href: snapshot.href,
        engineVersion: snapshot.engineVersion
      });
      return snapshot;
    });
  }

  function refreshCurrent() {
    setStatus('Capturing current snapshot...', 'warn');
    return captureSnapshot('current').then(function (snapshot) {
      applyCurrentSnapshot(snapshot);
      return snapshot;
    }).catch(function (error) {
      showError(error);
      throw error;
    });
  }

  function refreshCurrentWithRetry(attempts, delayMs) {
    setStatus('Waiting for Cocos runtime...', 'warn');
    return captureSnapshot('current').then(function (snapshot) {
      applyCurrentSnapshot(snapshot);
      return snapshot;
    }).catch(function (error) {
      if (attempts <= 1) {
        throw error;
      }

      return delay(delayMs).then(function () {
        return refreshCurrentWithRetry(attempts - 1, delayMs);
      });
    });
  }

  function applyCurrentSnapshot(snapshot) {
    applyPrefabReleaseHistory(snapshot);
    state.current = snapshot;
    state.view = 'current';
    setStatus('Captured ' + snapshot.summary.total + ' assets at ' + formatTime(snapshot.isoTime) + '.', 'ok');
    render();
  }

  function delay(ms) {
    return new Promise(function (resolve) {
      setTimeout(resolve, ms);
    });
  }

  function takeSnapshot(slot) {
    var label = slot === 'snapshotA' ? 'A' : 'B';
    state.checkMode = '';
    setStatus('Capturing Snapshot ' + label + '...', 'warn');
    captureSnapshot(label).then(function (snapshot) {
      state[slot] = snapshot;
      state.current = snapshot;
      state.view = slot;
      setStatus('Snapshot ' + label + ': ' + snapshot.summary.total + ' assets at ' + formatTime(snapshot.isoTime) + '.', 'ok');
      if (state.snapshotA && state.snapshotB) {
        state.diff = buildDiff(state.snapshotA, state.snapshotB);
      }
      render();
    }).catch(showError);
  }

  function compareSnapshots() {
    if (!state.snapshotA || !state.snapshotB) {
      setStatus('Take Snapshot A and Snapshot B before comparing.', 'warn');
      return;
    }

    state.checkMode = '';
    state.diff = buildDiff(state.snapshotA, state.snapshotB);
    state.view = 'diff';
    setStatus('Compared Snapshot A -> B.', 'ok');
    render();
  }

  function buildDiff(before, after) {
    var beforeMap = makeAssetMap(before.assets);
    var afterMap = makeAssetMap(after.assets);
    var rows = [];
    var summary = {
      added: 0,
      released: 0,
      refUp: 0,
      refDown: 0,
      refSame: 0,
      zeroCached: 0
    };

    Object.keys(beforeMap).forEach(function (id) {
      var a = beforeMap[id];
      var b = afterMap[id];
      if (!b) {
        summary.released += 1;
        rows.push(makeDiffRow('released', a, null));
      }
    });

    Object.keys(afterMap).forEach(function (id) {
      var a = beforeMap[id];
      var b = afterMap[id];
      if (!a) {
        summary.added += 1;
        if (b.refCount === 0) {
          summary.zeroCached += 1;
        }
        rows.push(makeDiffRow('added', null, b));
        return;
      }

      var beforeRef = typeof a.refCount === 'number' ? a.refCount : null;
      var afterRef = typeof b.refCount === 'number' ? b.refCount : null;
      var delta = beforeRef !== null && afterRef !== null ? afterRef - beforeRef : 0;

      if (afterRef === 0) {
        summary.zeroCached += 1;
      }

      if (delta > 0) {
        summary.refUp += 1;
        rows.push(makeDiffRow('ref-up', a, b));
      } else if (delta < 0) {
        summary.refDown += 1;
        rows.push(makeDiffRow('ref-down', a, b));
      } else {
        summary.refSame += 1;
        if (afterRef === 0) {
          rows.push(makeDiffRow('zero-cached', a, b));
        }
      }
    });

    return {
      before: before.isoTime,
      after: after.isoTime,
      summary: summary,
      rows: rows
    };
  }

  function makeAssetMap(assets) {
    var map = {};
    (assets || []).forEach(function (asset) {
      var id = asset.uuid || asset.key || [asset.bundle, asset.path, asset.name, asset.type].join('|');
      map[id] = asset;
    });
    return map;
  }

  function makeDiffRow(stateName, before, after) {
    var asset = after || before || {};
    var beforeRef = before && typeof before.refCount === 'number' ? before.refCount : null;
    var afterRef = after && typeof after.refCount === 'number' ? after.refCount : null;
    var delta = beforeRef !== null && afterRef !== null ? afterRef - beforeRef : null;

    return {
      state: stateName,
      refCount: afterRef,
      refBefore: beforeRef,
      refAfter: afterRef,
      delta: delta,
      uuid: asset.uuid || '',
      key: asset.key || '',
      name: asset.name || '',
      type: asset.type || '',
      category: asset.category || '',
      bundle: asset.bundle || '',
      path: asset.path || '',
      nativeUrl: asset.nativeUrl || '',
      width: asset.width || 0,
      height: asset.height || 0,
      memoryBytes: typeof asset.memoryBytes === 'number' ? asset.memoryBytes : null,
      prefabRefs: asset.prefabRefs || [],
      prefabRefCount: typeof asset.prefabRefCount === 'number' ? asset.prefabRefCount : 0,
      prefabRefsText: asset.prefabRefsText || '',
      releasedPrefabRefs: asset.releasedPrefabRefs || [],
      releasedPrefabRefCount: typeof asset.releasedPrefabRefCount === 'number' ? asset.releasedPrefabRefCount : 0,
      releasedPrefabRefsText: asset.releasedPrefabRefsText || ''
    };
  }

  function render() {
    renderTabs();
    renderFilterToggles();
    renderSummary();
    renderDiffSummary();
    renderTypeFilter();
    renderTable();
  }

  function renderTabs() {
    el.tabs.forEach(function (button) {
      button.classList.toggle('active', button.getAttribute('data-view') === state.view);
    });
  }

  function renderFilterToggles() {
    if (el.checkImageBtn) {
      el.checkImageBtn.classList.toggle('active', state.checkMode === 'imageMissingPrefabAlive');
    }
  }

  function renderSummary() {
    var snapshot = getActiveSnapshot();
    var diff = state.view === 'diff' ? state.diff : null;
    var metrics;

    if (diff) {
      metrics = [
        { label: 'Rows', value: diff.rows.length },
        { label: 'Added', value: diff.summary.added },
        { label: 'Released', value: diff.summary.released },
        { label: 'Ref Up', value: diff.summary.refUp },
        { label: 'Ref Down', value: diff.summary.refDown },
        { label: 'Zero Cached', value: diff.summary.zeroCached }
      ];
    } else if (snapshot) {
      metrics = [
        { label: 'Total', value: snapshot.summary.total, filterType: '' },
        { label: 'Heap', value: formatBytes(snapshot.summary.runtimeMemory && snapshot.summary.runtimeMemory.usedJSHeapSize) },
        { label: 'Assets Est.', value: formatBytes(snapshot.summary.estimatedMemoryBytes) },
        { label: 'ref > 0', value: snapshot.summary.refPositive },
        { label: 'ref = 0', value: snapshot.summary.refZero },
        { label: 'Prefab', value: snapshot.summary.byCategory.Prefab || 0, filterType: 'Prefab' },
        { label: 'Image', value: snapshot.summary.byCategory.Image || 0, filterType: 'Image' },
        { label: 'Json', value: snapshot.summary.byCategory.Json || 0, filterType: 'Json' }
      ];
    } else {
      metrics = [
        { label: 'Total', value: 0, filterType: '' },
        { label: 'Heap', value: '-' },
        { label: 'Assets Est.', value: '-' },
        { label: 'ref > 0', value: 0 },
        { label: 'ref = 0', value: 0 },
        { label: 'Prefab', value: 0, filterType: 'Prefab' },
        { label: 'Image', value: 0, filterType: 'Image' },
        { label: 'Json', value: 0, filterType: 'Json' }
      ];
    }

    el.summary.innerHTML = metrics.map(function (metric) {
      var filterType = Object.prototype.hasOwnProperty.call(metric, 'filterType') ? metric.filterType : null;
      var className = 'metric';

      if (filterType !== null) {
        className += ' metric-filter';
        if ((el.typeFilter.value || '') === filterType) {
          className += ' active';
        }
      }

      return '<div class="' + className + '"' + (filterType !== null ? ' data-filter-type="' + escapeAttr(filterType) + '"' : '') + '><div class="label">' + escapeHtml(metric.label) + '</div><div class="value">' + escapeHtml(metric.value) + '</div></div>';
    }).join('');
  }

  function onSummaryClick(event) {
    var card = event && event.target && event.target.closest ? event.target.closest('.metric-filter') : null;
    var filterType;

    if (!card || !el.summary.contains(card)) {
      return;
    }

    filterType = card.getAttribute('data-filter-type');
    el.typeFilter.value = filterType || '';
    renderSummary();
    renderTable();
  }

  function toggleCheckImageFilter() {
    if (state.checkMode === 'imageMissingPrefabAlive') {
      state.checkMode = '';
      render();
      return;
    }

    state.view = 'current';
    state.checkMode = 'imageMissingPrefabAlive';
    el.typeFilter.value = 'Image';
    el.refFilter.value = 'positive';
    setStatus('Showing loaded images whose prefab refs were released.', 'warn');
    render();
  }

  function renderDiffSummary() {
    if (!state.diff || state.view !== 'diff') {
      el.diffSummary.classList.remove('visible');
      el.diffSummary.innerHTML = '';
      return;
    }

    var items = [
      ['A', formatTime(state.diff.before)],
      ['B', formatTime(state.diff.after)],
      ['Added', state.diff.summary.added],
      ['Released', state.diff.summary.released],
      ['Ref Up', state.diff.summary.refUp],
      ['Ref Down', state.diff.summary.refDown]
    ];

    el.diffSummary.innerHTML = items.map(function (item) {
      return '<div class="diff-chip"><span>' + escapeHtml(item[0]) + '</span><strong>' + escapeHtml(item[1]) + '</strong></div>';
    }).join('');
    el.diffSummary.classList.add('visible');
  }

  function renderTypeFilter() {
    var rows = getRawRows();
    var currentValue = el.typeFilter.value;
    var types = {};

    rows.forEach(function (row) {
      var type = row.category || row.type || 'Unknown';
      types[type] = true;
    });

    var options = ['<option value="">All types</option>'].concat(Object.keys(types).sort().map(function (type) {
      return '<option value="' + escapeAttr(type) + '">' + escapeHtml(type) + '</option>';
    }));

    el.typeFilter.innerHTML = options.join('');
    if (types[currentValue]) {
      el.typeFilter.value = currentValue;
    }
  }

  function renderTable() {
    state.tableRows = getFilteredRows();
    state.tableRenderLimit = Math.min(getTableChunkSize(), state.tableRows.length);
    if (el.tableWrap) {
      el.tableWrap.scrollTop = 0;
    }
    renderVisibleTableRows();
  }

  function renderVisibleTableRows() {
    var rows = state.tableRows || [];
    var visibleRows = rows.slice(0, state.tableRenderLimit);

    if (!visibleRows.length) {
      el.assetRows.innerHTML = '<tr><td colspan="7" class="empty">No rows for the current view/filter.</td></tr>';
    } else {
      el.assetRows.innerHTML = visibleRows.map(renderRow).join('');
    }

    el.rowCount.textContent = visibleRows.length + ' / ' + rows.length + ' rows';
    ensureTableViewportFilled();
  }

  function onTableScroll() {
    if (!el.tableWrap || state.tableRenderLimit >= (state.tableRows || []).length) {
      return;
    }

    if (el.tableWrap.scrollTop + el.tableWrap.clientHeight < el.tableWrap.scrollHeight - 120) {
      return;
    }

    state.tableRenderLimit = Math.min(state.tableRenderLimit + getTableChunkSize(), state.tableRows.length);
    renderVisibleTableRows();
  }

  function ensureTableViewportFilled() {
    if (!el.tableWrap || state.tableRenderLimit >= (state.tableRows || []).length) {
      return;
    }

    if (el.tableWrap.scrollHeight > el.tableWrap.clientHeight + 24) {
      return;
    }

    state.tableRenderLimit = Math.min(state.tableRenderLimit + getTableChunkSize(), state.tableRows.length);
    renderVisibleTableRows();
  }

  function getTableChunkSize() {
    return 200;
  }

  function getActiveSnapshot() {
    if (state.view === 'snapshotA') {
      return state.snapshotA;
    }
    if (state.view === 'snapshotB') {
      return state.snapshotB;
    }
    return state.current;
  }

  function getRawRows() {
    if (state.view === 'diff') {
      return state.diff ? state.diff.rows : [];
    }

    var snapshot = getActiveSnapshot();
    return snapshot ? snapshot.assets : [];
  }

  function getFilteredRows() {
    var search = (el.searchInput.value || '').trim().toLowerCase();
    var type = el.typeFilter.value;
    var refFilter = el.refFilter.value;
    var rows = getRawRows().filter(function (row) {
      if (state.checkMode === 'imageMissingPrefabAlive' && !isImageMissingPrefabAliveRow(row)) {
        return false;
      }

      if (type && (row.category || row.type) !== type) {
        return false;
      }

      if (refFilter === 'positive' && !(row.refCount > 0)) {
        return false;
      }
      if (refFilter === 'zero' && row.refCount !== 0) {
        return false;
      }
      if (refFilter === 'changed' && state.view === 'diff' && row.state !== 'added' && row.state !== 'released' && row.state !== 'ref-up' && row.state !== 'ref-down') {
        return false;
      }
      if (refFilter === 'changed' && state.view !== 'diff') {
        return false;
      }

      if (!search) {
        return true;
      }

      var haystack = [
        row.name,
        row.path,
        row.nativeUrl,
        row.uuid,
        row.key,
        row.bundle,
        row.type,
        row.category,
        row.state,
        row.prefabRefsText,
        row.releasedPrefabRefsText
      ].join('|').toLowerCase();
      return haystack.indexOf(search) !== -1;
    });

    rows.sort(compareRows);
    return rows;
  }

  function compareRows(a, b) {
    var key = state.sortKey;
    var av;
    var bv;

    if (key === 'memoryBytes') {
      av = typeof a.memoryBytes === 'number' ? a.memoryBytes : -1;
      bv = typeof b.memoryBytes === 'number' ? b.memoryBytes : -1;
    } else if (key === 'refCount') {
      av = typeof a.refCount === 'number' ? a.refCount : -1;
      bv = typeof b.refCount === 'number' ? b.refCount : -1;
    } else if (key === 'delta') {
      av = typeof a.delta === 'number' ? a.delta : 0;
      bv = typeof b.delta === 'number' ? b.delta : 0;
    } else {
      av = (a[key] || '').toString().toLowerCase();
      bv = (b[key] || '').toString().toLowerCase();
    }

    if (av < bv) {
      return -1 * state.sortDir;
    }
    if (av > bv) {
      return 1 * state.sortDir;
    }
    return 0;
  }

  function isImageMissingPrefabAliveRow(row) {
    return !!row
      && row.category === 'Image'
      && row.refCount > 0
      && row.releasedPrefabRefCount > 0;
  }

  function renderRow(row) {
    var rowState = getRowState(row);
    var refText = state.view === 'diff'
      ? formatRefRange(row.refBefore, row.refAfter)
      : formatRef(row.refCount);
    var deltaText = formatDelta(row.delta);
    var memoryText = formatBytes(row.memoryBytes);
    var sizeText = row.width && row.height ? row.width + 'x' + row.height : '';
    var name = row.name || '(unnamed)';
    var pathText = row.path || row.nativeUrl || row.key || '';
    var typeText = row.category ? row.category + ' / ' + stripCc(row.type) : stripCc(row.type);
    var prefabRefsText = state.checkMode === 'imageMissingPrefabAlive'
      ? (row.releasedPrefabRefsText || '')
      : (row.prefabRefsText || '');

    return [
      '<tr>',
      '<td><span class="badge ' + escapeAttr(rowState.className) + '">' + escapeHtml(rowState.label) + '</span></td>',
      '<td>' + escapeHtml(refText) + '</td>',
      '<td>' + deltaText + '</td>',
      '<td><div class="cell-main">' + escapeHtml(typeText) + '</div></td>',
      '<td><div class="cell-main" title="' + escapeAttr(name) + '">' + escapeHtml(name) + '</div><div class="cell-sub" title="' + escapeAttr(pathText) + '">' + escapeHtml(pathText) + '</div></td>',
      '<td><div class="cell-main ref-sub" title="' + escapeAttr(prefabRefsText) + '">' + escapeHtml(prefabRefsText || '-') + '</div></td>',
      '<td><div class="cell-main">' + escapeHtml(memoryText) + '</div><div class="cell-sub">' + escapeHtml(sizeText) + '</div></td>',
      '</tr>'
    ].join('');
  }

  function clearPrefabRefHistory() {
    state.prefabRefHistory = {};
  }

  function applyPrefabReleaseHistory(snapshot) {
    var assets = snapshot && snapshot.assets || [];
    var imageUuids = {};
    var loadedPrefabs = {};

    assets.forEach(function (asset) {
      if (!asset || !asset.uuid) {
        return;
      }
      if (asset.category === 'Image') {
        imageUuids[asset.uuid] = true;
      } else if (asset.category === 'Prefab') {
        loadedPrefabs[asset.uuid] = true;
      }
    });

    Object.keys(state.prefabRefHistory).forEach(function (uuid) {
      if (!imageUuids[uuid]) {
        delete state.prefabRefHistory[uuid];
      }
    });

    assets.forEach(function (asset) {
      var historyByImage;
      var releasedRefs;

      if (!asset || asset.category !== 'Image' || !asset.uuid) {
        return;
      }

      historyByImage = state.prefabRefHistory[asset.uuid] || {};
      (asset.prefabRefs || []).forEach(function (ref) {
        if (ref && ref.uuid) {
          historyByImage[ref.uuid] = ref;
        }
      });
      state.prefabRefHistory[asset.uuid] = historyByImage;

      releasedRefs = Object.keys(historyByImage).map(function (uuid) {
        return historyByImage[uuid];
      }).filter(function (ref) {
        return !!(ref && ref.uuid && !loadedPrefabs[ref.uuid]);
      });

      asset.releasedPrefabRefs = releasedRefs;
      asset.releasedPrefabRefCount = releasedRefs.length;
      asset.releasedPrefabRefsText = releasedRefs.map(function (ref) {
        return ref.displayName || ref.path || ref.name || ref.uuid;
      }).join(', ');
    });
  }

  function getRowState(row) {
    if (state.view === 'diff') {
      return {
        label: row.state || 'unknown',
        className: row.state || 'unknown'
      };
    }

    if (row.refCount === 0) {
      return { label: 'zero-cached', className: 'zero-cached' };
    }
    if (row.refCount > 0) {
      return { label: 'used', className: 'used' };
    }
    return { label: 'unknown', className: 'unknown' };
  }

  function formatRef(value) {
    return typeof value === 'number' ? String(value) : '-';
  }

  function formatRefRange(before, after) {
    return formatRef(before) + ' -> ' + formatRef(after);
  }

  function formatDelta(value) {
    if (typeof value !== 'number' || value === 0) {
      return '';
    }
    var className = value > 0 ? 'delta-up' : 'delta-down';
    var text = value > 0 ? '+' + value : String(value);
    return '<span class="' + className + '">' + escapeHtml(text) + '</span>';
  }

  function formatBytes(value) {
    var units = ['B', 'KB', 'MB', 'GB'];
    var size = typeof value === 'number' ? value : NaN;
    var unitIndex = 0;

    if (!(size >= 0)) {
      return '-';
    }
    while (size >= 1024 && unitIndex < units.length - 1) {
      size /= 1024;
      unitIndex += 1;
    }
    return (size >= 100 || unitIndex === 0 ? size.toFixed(0) : size.toFixed(1)) + ' ' + units[unitIndex];
  }

  function exportData() {
    var payload = {
      exportedAt: new Date().toISOString(),
      current: state.current,
      snapshotA: state.snapshotA,
      snapshotB: state.snapshotB,
      diff: state.diff
    };
    var blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    var url = URL.createObjectURL(blob);
    var link = document.createElement('a');
    link.href = url;
    link.download = 'resource-profiler-' + new Date().toISOString().replace(/[:.]/g, '-') + '.json';
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
    setStatus('Exported profiler JSON.', 'ok');
  }

  function setStatus(text, kind) {
    el.status.textContent = text;
    el.status.className = 'status' + (kind ? ' ' + kind : '');
    if (kind === 'error' || kind === 'warn') {
      var key = kind + ':' + text;
      if (state.lastStatusLogKey !== key) {
        state.lastStatusLogKey = key;
        addLog(kind === 'error' ? 'error' : 'warn', 'Status: ' + text);
      }
    }
  }

  function showError(error) {
    addLog('error', 'Error.', {
      error: errorToString(error)
    });
    setStatus(error && error.message || String(error), 'error');
  }

  function addLog(level, message, data) {
    if (!state || !state.logs) {
      return;
    }

    state.logSeq += 1;
    state.logs.push({
      id: state.logSeq,
      time: new Date().toLocaleTimeString(),
      level: level || 'info',
      message: message || '',
      data: data
    });

    if (state.logs.length > state.maxLogs) {
      state.logs.splice(0, state.logs.length - state.maxLogs);
    }

    renderLogs();
  }

  function renderLogs() {
    if (!el.logOutput) {
      return;
    }

    el.logOutput.innerHTML = state.logs.map(function (entry) {
      return '<span class="log-line-' + escapeAttr(entry.level) + '">' + escapeHtml(formatLog(entry)) + '</span>';
    }).join('\n');
    el.logOutput.scrollTop = el.logOutput.scrollHeight;
  }

  function formatLog(entry) {
    var text = '[' + entry.time + '] [' + entry.level.toUpperCase() + '] ' + entry.message;
    if (entry.data !== undefined) {
      text += ' ' + safeJson(entry.data);
    }
    return text;
  }

  function copyLogs() {
    var text = state.logs.map(formatLog).join('\n');

    try {
      if (clipboard && clipboard.writeText) {
        clipboard.writeText(text);
      } else {
        fallbackCopyText(text);
      }
      addLog('info', 'Logs copied.', {
        count: state.logs.length
      });
      setStatus('Logs copied.', 'ok');
    } catch (error) {
      addLog('error', 'Copy logs failed.', {
        error: errorToString(error)
      });
      setStatus('Copy logs failed: ' + errorToString(error), 'error');
    }
  }

  function fallbackCopyText(text) {
    var textarea = document.createElement('textarea');
    textarea.value = text;
    textarea.style.position = 'fixed';
    textarea.style.left = '-9999px';
    document.body.appendChild(textarea);
    textarea.select();
    document.execCommand('copy');
    document.body.removeChild(textarea);
  }

  function clearLogs() {
    state.logs = [];
    renderLogs();
    addLog('info', 'Logs cleared.');
  }

  function safeJson(value) {
    try {
      return JSON.stringify(value);
    } catch (error) {
      return String(value);
    }
  }

  function errorToString(error) {
    if (!error) {
      return '';
    }
    return error.message || String(error);
  }

  function formatTime(isoTime) {
    if (!isoTime) {
      return '-';
    }
    try {
      return new Date(isoTime).toLocaleTimeString();
    } catch (error) {
      return isoTime;
    }
  }

  function stripCc(type) {
    return (type || '').replace(/^cc\./, '');
  }

  function escapeHtml(value) {
    return String(value === undefined || value === null ? '' : value)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function escapeAttr(value) {
    return escapeHtml(value);
  }
})();
