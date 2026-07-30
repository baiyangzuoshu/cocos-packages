;(function () {
  'use strict';

  var fs = require('fs');
  var path = require('path');
  var electronModule = null;

  try {
    electronModule = require('electron');
  } catch (error) {
    electronModule = null;
  }

  var probeSource = fs.readFileSync(path.join(__dirname, 'runtime-node-tree.js'), 'utf8');
  var projectSettings = readProjectSettings();
  var state = {
    injected: false,
    tree: null,
    selectedId: '',
    currentDetail: null,
    expanded: {},
    logs: [],
    timer: null,
    lastRenderKey: '',
    refreshPromise: null,
    logFilters: {
      log: true,
      warn: true,
      error: true
    },
    detailSections: {
      node: true,
      transform: true,
      state: true,
      components: true
    },
    debuggerAttached: false,
    debuggerContexts: [],
    debuggerFrames: [],
    debuggerTargets: [],
    debuggerSessions: {},
    device: {
      width: projectSettings.width,
      height: projectSettings.height
    },
    network: {
      mode: 'normal'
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
    restoreNetworkSettings();
    renderTree();
    renderDetail();
    addLog('Ready. Default preview port: ' + projectSettings.previewPort);
  }

  function bindElements() {
    el.status = document.getElementById('status');
    el.urlInput = document.getElementById('urlInput');
    el.openBtn = document.getElementById('openBtn');
    el.injectBtn = document.getElementById('injectBtn');
    el.refreshBtn = document.getElementById('refreshBtn');
    el.autoRefresh = document.getElementById('autoRefresh');
    el.intervalInput = document.getElementById('intervalInput');
    el.searchInput = document.getElementById('searchInput');
    el.expandBtn = document.getElementById('expandBtn');
    el.collapseBtn = document.getElementById('collapseBtn');
    el.summary = document.getElementById('summary');
    el.treeRoot = document.getElementById('treeRoot');
    el.detailOutput = document.getElementById('detailOutput');
    el.flashBtn = document.getElementById('flashBtn');
    el.clearLogBtn = document.getElementById('clearLogBtn');
    el.copyLogBtn = document.getElementById('copyLogBtn');
    el.logFilterLogBtn = document.getElementById('logFilterLogBtn');
    el.logFilterWarnBtn = document.getElementById('logFilterWarnBtn');
    el.logFilterErrorBtn = document.getElementById('logFilterErrorBtn');
    el.logOutput = document.getElementById('logOutput');
    el.reloadBtn = document.getElementById('reloadBtn');
    el.deviceWidth = document.getElementById('deviceWidth');
    el.deviceHeight = document.getElementById('deviceHeight');
    el.swapDeviceBtn = document.getElementById('swapDeviceBtn');
    el.projectSizeBtn = document.getElementById('projectSizeBtn');
    el.fitModeSelect = document.getElementById('fitModeSelect');
    el.networkModeSelect = document.getElementById('networkModeSelect');
    el.gameStage = document.getElementById('gameStage');
    el.deviceShell = document.getElementById('deviceShell');
    el.deviceFrame = document.getElementById('deviceFrame');
    el.gameHint = document.getElementById('gameHint');
    el.gameView = document.getElementById('gameView');
  }

  function bindEvents() {
    el.openBtn.addEventListener('click', openGame);
    el.injectBtn.addEventListener('click', function () {
      injectProbe().then(function () {
        return refreshTree('inject');
      }).catch(showError);
    });
    el.refreshBtn.addEventListener('click', function () {
      refreshTree('button').catch(showError);
    });
    el.autoRefresh.addEventListener('change', syncAutoRefresh);
    el.intervalInput.addEventListener('change', syncAutoRefresh);
    el.searchInput.addEventListener('input', renderTree);
    el.expandBtn.addEventListener('click', expandAll);
    el.collapseBtn.addEventListener('click', collapseAll);
    el.flashBtn.addEventListener('click', flashSelected);
    el.copyLogBtn.addEventListener('click', copyLogs);
    el.clearLogBtn.addEventListener('click', function () {
      state.logs = [];
      renderLogs();
    });
    el.logFilterLogBtn.addEventListener('click', function () {
      toggleLogFilter('log');
    });
    el.logFilterWarnBtn.addEventListener('click', function () {
      toggleLogFilter('warn');
    });
    el.logFilterErrorBtn.addEventListener('click', function () {
      toggleLogFilter('error');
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
      applyDeviceSize(true);
    });
    el.projectSizeBtn.addEventListener('click', function () {
      state.device.width = projectSettings.width;
      state.device.height = projectSettings.height;
      syncDeviceInputs();
      saveDeviceSettings();
      applyDeviceSize(true);
    });
    el.fitModeSelect.addEventListener('change', function () {
      state.display.mode = validDisplayMode(el.fitModeSelect.value) ? el.fitModeSelect.value : 'view';
      saveDisplaySettings();
      applyDeviceSize(false);
    });
    el.networkModeSelect.addEventListener('change', function () {
      state.network.mode = validNetworkMode(el.networkModeSelect.value) ? el.networkModeSelect.value : 'normal';
      saveNetworkSettings();
      applyDeviceSize(false);
      applySelectedNetworkMode().catch(showError);
    });
    el.reloadBtn.addEventListener('click', function () {
      state.injected = false;
      if (isWebViewElement() && el.gameView.reload) {
        el.gameView.reload();
      } else if (el.gameView) {
        el.gameView.src = el.urlInput.value;
      }
    });

    el.treeRoot.addEventListener('click', function (event) {
      var toggle = closest(event.target, 'toggle');
      var row = closest(event.target, 'node-row');

      if (toggle) {
        var toggleId = toggle.getAttribute('data-id');
        state.expanded[toggleId] = !state.expanded[toggleId];
        renderTree();
        return;
      }

      if (row) {
        selectNode(row.getAttribute('data-id'));
      }
    });
    el.detailOutput.addEventListener('click', function (event) {
      var toggle = closest(event.target, 'detail-toggle');
      var sectionId = toggle && toggle.getAttribute('data-section');

      if (!sectionId) {
        return;
      }

      state.detailSections[sectionId] = !state.detailSections[sectionId];
      renderDetail();
    });
    el.detailOutput.addEventListener('change', function (event) {
      var target = event.target;
      var scaleEditor = closest(target, 'detail-scale-editor');

      if (target && target.classList && target.classList.contains('detail-visible-input')) {
        setSelectedNodeActive(!!target.checked);
        return;
      }

      if (scaleEditor) {
        submitScaleEditor(scaleEditor);
      }
    });

    el.gameView.addEventListener('did-start-loading', function () {
      state.injected = false;
      applyDeviceSize(false);
      setStatus('Loading game...', 'warn');
    });
    el.gameView.addEventListener('did-finish-load', function () {
      state.injected = false;
      setStatus('Game loaded. Injecting...', 'warn');
      applyDeviceSize(false);
      applyGameViewportWithRetry(20, 250);
      injectProbe().then(function () {
        return refreshTree('did-finish-load');
      }).catch(showError).finally(syncAutoRefresh);
    });
    el.gameView.addEventListener('did-fail-load', function (event) {
      if (event && event.errorCode === -3) {
        return;
      }
      showError(new Error('Game load failed: ' + (event && event.errorDescription || 'unknown')));
    });
    el.gameView.addEventListener('dom-ready', function () {
      applyDeviceSize(false);
      applyGameViewportWithRetry(12, 250);
    });
    el.gameView.addEventListener('load', function () {
      state.injected = false;
      state.debuggerContexts = [];
      state.debuggerFrames = [];
      state.debuggerTargets = [];
      state.debuggerSessions = {};
      applyDeviceSize(false);
      applyGameViewportWithRetry(20, 250);
      installGuestLogBridgeWithRetry(20, 250);
      injectProbe().then(function () {
        return refreshTree('load');
      }).catch(showError).finally(syncAutoRefresh);
    });
    window.addEventListener('message', function (event) {
      var data = event && event.data;
      if (!data || !data.__CocosRealtimeTreeMessage) {
        return;
      }

      if (data.type === 'console') {
        addLog(normalizeLogLevel(data.level), 'Guest console: ' + data.message);
      } else if (data.type === 'error') {
        addLog('error', 'Guest runtime error: ' + data.message);
      }
    });
    window.addEventListener('resize', function () {
      applyDeviceSize(false);
    });
  }

  function restoreUrl() {
    var url = '';
    try {
      url = localStorage.getItem('cocos-realtime-tree.url') || '';
    } catch (error) {
    }
    el.urlInput.value = url || ('http://localhost:' + projectSettings.previewPort + '/');
  }

  function openGame() {
    var url = (el.urlInput.value || '').trim() || ('http://localhost:' + projectSettings.previewPort + '/');
    el.urlInput.value = url;
    try {
      localStorage.setItem('cocos-realtime-tree.url', url);
    } catch (error) {
    }
    state.injected = false;
    state.tree = null;
    state.selectedId = '';
    state.currentDetail = null;
    renderTree();
    renderDetail();
    applyDeviceSize(false);
    setStatus('Opening ' + url, 'warn');
    el.gameView.src = url;
  }

  function injectProbe() {
    var code = [
      '(function () {',
      probeSource,
      'return !!(window.__CocosRealtimeTreeProbe && window.__CocosRealtimeTreeProbe.capture);',
      '})();'
    ].join('\n');

    return executeInGame(code).then(function (ok) {
      if (!ok) {
        throw new Error('Probe injection failed.');
      }
      state.injected = true;
      addLog('log', 'Probe injected.');
      setStatus('Probe injected.', 'ok');
      return true;
    });
  }

  function ensureProbe() {
    return state.injected ? Promise.resolve(true) : injectProbe();
  }

  function refreshTree(source) {
    if (state.refreshPromise) {
      return state.refreshPromise;
    }

    state.refreshPromise = ensureProbe().then(function () {
      return executeInGame('window.__CocosRealtimeTreeProbe.capture({ maxDepth: 80 });');
    }).then(function (snapshot) {
      if (!snapshot || !snapshot.ok) {
        throw new Error(snapshot && snapshot.error || 'Capture failed.');
      }

      state.tree = snapshot.tree;
      if (state.tree && state.expanded[state.tree.id] === undefined) {
        state.expanded[state.tree.id] = true;
      }
      setStatus('Live: ' + snapshot.summary.total + ' nodes, ' + formatTime(snapshot.isoTime), 'ok');
      el.summary.textContent = snapshot.summary.total + ' nodes | active ' + snapshot.summary.active + ' | inactive ' + snapshot.summary.inactive;
      renderTree();
      return snapshot;
    }).finally(function () {
      state.refreshPromise = null;
    });

    return state.refreshPromise;
  }

  function syncAutoRefresh() {
    clearAutoRefreshTimer();

    if (!el.autoRefresh.checked) {
      return;
    }

    queueNextAutoRefresh();
  }

  function clearAutoRefreshTimer() {
    if (!state.timer) {
      return;
    }

    clearTimeout(state.timer);
    state.timer = null;
  }

  function queueNextAutoRefresh() {
    clearAutoRefreshTimer();

    if (!el.autoRefresh.checked) {
      return;
    }

    var interval = Math.max(100, parseInt(el.intervalInput.value, 10) || 2000);
    state.timer = setTimeout(function () {
      state.timer = null;

      refreshTree('auto').catch(function (error) {
        setStatus(error.message || String(error), 'error');
      }).finally(function () {
        if (el.autoRefresh.checked) {
          queueNextAutoRefresh();
        }
      });
    }, interval);
  }

  function renderTree() {
    if (!state.tree) {
      el.treeRoot.className = 'tree-root empty';
      el.treeRoot.textContent = 'Open a running Cocos web preview, then inject.';
      el.summary.textContent = '0 nodes';
      return;
    }

    var search = (el.searchInput.value || '').trim().toLowerCase();
    el.treeRoot.className = 'tree-root';
    el.treeRoot.innerHTML = renderNode(state.tree, search, false);
  }

  function installGuestLogBridgeWithRetry(attempts, delayMs) {
    return installGuestLogBridge().catch(function () {
      if (attempts <= 1) {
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
      'if (window.__CocosRealtimeTreeLogBridgeInstalled) return true;',
      'window.__CocosRealtimeTreeLogBridgeInstalled = true;',
      'function normalizeArg(arg) {',
      '  if (arg instanceof Error) { return arg.stack || arg.message || String(arg); }',
      '  if (typeof arg === "string") return arg;',
      '  try { return JSON.stringify(arg); } catch (error) { return String(arg); }',
      '}',
      'function send(type, level, message) {',
      '  try {',
      '    window.parent.postMessage({',
      '      __CocosRealtimeTreeMessage: true,',
      '      type: type,',
      '      level: level,',
      '      message: message',
      '    }, "*");',
      '  } catch (error) {}',
      '}',
      '["log", "info", "warn", "error", "debug"].forEach(function (level) {',
      '  var original = console[level];',
      '  console[level] = function () {',
      '    var args = Array.prototype.slice.call(arguments);',
      '    send("console", level, args.map(normalizeArg).join(" "));',
      '    if (original) return original.apply(console, args);',
      '  };',
      '});',
      'window.addEventListener("error", function (event) {',
      '  send("error", "error", event.message || "Script error");',
      '});',
      'window.addEventListener("unhandledrejection", function (event) {',
      '  send("error", "error", "Unhandled rejection: " + normalizeArg(event.reason));',
      '});',
      'return true;',
      '})();'
    ].join('\n'));
  }

  function renderNode(node, search, forceVisible) {
    var hasSearch = !!search;
    var matched = hasSearch && matchesSearch(node, search);
    var hasChildren = node.children && node.children.length > 0;
    var open = hasSearch || !!state.expanded[node.id];
    var childHtml = [];

    if (hasChildren && (hasSearch || open || forceVisible)) {
      (node.children || []).forEach(function (child) {
        var html = renderNode(child, search, forceVisible || (hasSearch && matched));
        if (html) {
          childHtml.push(html);
        }
      });
    }

    if (hasSearch && !matched && !childHtml.length && !forceVisible) {
      return '';
    }

    var comps = node.components && node.components.length ? node.components.join(', ') : '';
    var activeClass = node.activeInHierarchy ? '' : ' inactive';
    var selectedClass = node.id === state.selectedId ? ' selected' : '';
    var html = [
      '<div class="tree-node">',
      '<div class="node-row' + selectedClass + '" data-id="' + escapeAttr(node.id) + '">',
      '<span class="toggle" data-id="' + escapeAttr(node.id) + '">' + (hasChildren ? (open ? '-' : '+') : '') + '</span>',
      '<span class="node-name' + activeClass + '">' + escapeHtml(node.name || '(unnamed)') + '</span>',
      '<span class="node-meta">[' + escapeHtml(node.childCount) + '] ' + escapeHtml(Math.round(node.width)) + 'x' + escapeHtml(Math.round(node.height)) + '</span>',
      comps ? '<span class="node-comps">' + escapeHtml(comps) + '</span>' : '',
      '</div>'
    ];

    if (hasChildren && open) {
      html.push('<div class="children">' + childHtml.join('') + '</div>');
    }

    html.push('</div>');
    return html.join('');
  }

  function matchesSearch(node, search) {
    if (!search) {
      return true;
    }

    var text = [
      node.name,
      node.id,
      (node.components || []).join('|')
    ].join('|').toLowerCase();
    return text.indexOf(search) !== -1;
  }

  function selectNode(id) {
    state.selectedId = id;
    renderTree();
    loadNodeDetail(id).catch(showError);
  }

  function loadNodeDetail(id) {
    return executeInGame('window.__CocosRealtimeTreeProbe.detail(' + JSON.stringify(id) + ');').then(function (detail) {
      if (!detail || !detail.ok) {
        throw new Error(detail && detail.error || 'Node detail failed.');
      }
      state.currentDetail = detail;
      renderDetail();
      return detail;
    });
  }

  function setSelectedNodeActive(active) {
    if (!state.selectedId) {
      return;
    }

    executeInGame('window.__CocosRealtimeTreeProbe.setActive(' + JSON.stringify(state.selectedId) + ', ' + JSON.stringify(!!active) + ');').then(function (result) {
      if (!result || !result.ok) {
        throw new Error(result && result.error || 'Set active failed.');
      }
      return refreshTree('set-active');
    }).then(function () {
      return loadNodeDetail(state.selectedId);
    }).catch(showError);
  }

  function setSelectedNodeScale(scaleX, scaleY) {
    if (!state.selectedId) {
      return;
    }

    executeInGame('window.__CocosRealtimeTreeProbe.setScale('
      + JSON.stringify(state.selectedId) + ', '
      + JSON.stringify(scaleX) + ', '
      + JSON.stringify(scaleY) + ');').then(function (result) {
      if (!result || !result.ok) {
        throw new Error(result && result.error || 'Set scale failed.');
      }
      return refreshTree('set-scale');
    }).then(function () {
      return loadNodeDetail(state.selectedId);
    }).catch(function (error) {
      loadNodeDetail(state.selectedId).catch(function () {});
      showError(error);
    });
  }

  function submitScaleEditor(scaleEditor) {
    if (!scaleEditor) {
      return;
    }

    var inputX = scaleEditor.querySelector('input[data-axis="x"]');
    var inputY = scaleEditor.querySelector('input[data-axis="y"]');
    var scaleX = inputX ? parseFloat(inputX.value) : NaN;
    var scaleY = inputY ? parseFloat(inputY.value) : NaN;

    if (!isFinite(scaleX) || !isFinite(scaleY)) {
      loadNodeDetail(state.selectedId).catch(function () {});
      showError(new Error('Scale must be a valid number.'));
      return;
    }

    setSelectedNodeScale(scaleX, scaleY);
  }

  function renderDetail() {
    var detail = state.currentDetail;

    if (!detail || !detail.ok) {
      el.detailOutput.innerHTML = '<div class="detail-empty">No node selected.</div>';
      return;
    }

    el.detailOutput.innerHTML = [
      renderDetailToolbar(detail),
      renderDetailSection('node', 'Node', [
        renderDetailRow('Name', detail.name || '(unnamed)'),
        renderDetailRow('ID', detail.id || ''),
        renderDetailRow('Children', formatNumber(detail.childCount)),
        renderDetailRow('Components', formatNumber(detail.componentCount))
      ]),
      renderDetailSection('transform', 'Transform', [
        renderDetailRow('Position', formatXY(detail.position)),
        renderDetailRow('Size', formatSize(detail.size)),
        renderDetailRow('Anchor', formatXY(detail.anchor)),
        renderScaleRow(detail),
        renderDetailRow('Rotation', formatNumber(detail.rotation))
      ]),
      renderDetailSection('state', 'State', [
        renderDetailRow('Active', formatBool(detail.active)),
        renderDetailRow('In Hierarchy', formatBool(detail.activeInHierarchy)),
        renderDetailRow('Opacity', formatNumber(detail.opacity)),
        renderDetailRow('Z Index', formatNumber(detail.zIndex)),
        renderDetailRow('Color', detail.color || '-', !detail.color)
      ]),
      renderDetailSection('components', 'Components', [
        renderComponentRow(detail.components || [])
      ])
    ].join('');
  }

  function renderDetailSection(sectionId, title, rows) {
    var open = state.detailSections[sectionId] !== false;
    return [
      '<section class="detail-section">',
      '<button class="detail-toggle' + (open ? '' : ' collapsed') + '" data-section="' + escapeAttr(sectionId) + '">',
      '<span class="detail-caret">' + (open ? 'v' : '>') + '</span>',
      '<span class="detail-title">' + escapeHtml(title) + '</span>',
      '</button>',
      open ? '<div class="detail-body">' + rows.join('') + '</div>' : '',
      '</section>'
    ].join('');
  }

  function renderDetailToolbar(detail) {
    return [
      '<div class="detail-toolbar">',
      '<div class="detail-toolbar-main">',
      '<div class="detail-toolbar-title">' + escapeHtml(detail.name || '(unnamed)') + '</div>',
      '<div class="detail-toolbar-status ' + (detail.active ? 'is-active' : 'is-hidden') + '">'
        + escapeHtml(detail.active ? 'Visible' : 'Hidden')
        + '</div>',
      '</div>',
      '<label class="detail-visible-toggle' + (detail.canToggleActive ? '' : ' is-disabled') + '">',
      '<input class="detail-visible-input" type="checkbox"'
        + (detail.active ? ' checked' : '')
        + (detail.canToggleActive ? '' : ' disabled')
        + '>',
      '<span class="detail-visible-slider"></span>',
      '<span class="detail-visible-label">Visible</span>',
      '</label>',
      !detail.canToggleActive ? '<div class="detail-hint">Scene root cannot be hidden.</div>' : '',
      '</div>'
    ].join('');
  }

  function renderDetailRow(label, value, muted) {
    return '<div class="detail-row">'
      + '<div class="detail-label">' + escapeHtml(label) + '</div>'
      + '<div class="detail-value' + (muted ? ' muted' : '') + '">' + escapeHtml(value) + '</div>'
      + '</div>';
  }

  function renderScaleRow(detail) {
    var scale = detail.scale || {};
    return '<div class="detail-row">'
      + '<div class="detail-label">Scale</div>'
      + '<div class="detail-value">'
      + '<div class="detail-scale-editor">'
      + renderScaleInput('x', scale.x, !detail.canEditScale)
      + renderScaleInput('y', scale.y, !detail.canEditScale)
      + '</div>'
      + (!detail.canEditScale ? '<div class="detail-hint">Scene root does not support scale edit.</div>' : '')
      + '</div>'
      + '</div>';
  }

  function renderScaleInput(axis, value, disabled) {
    return '<label class="detail-scale-field">'
      + '<span>' + escapeHtml(axis.toUpperCase()) + '</span>'
      + '<input class="detail-scale-input" type="number" step="0.1" data-axis="' + escapeAttr(axis) + '" value="' + escapeAttr(formatNumber(value)) + '"' + (disabled ? ' disabled' : '') + '>'
      + '</label>';
  }

  function renderComponentRow(components) {
    if (!components.length) {
      return renderDetailRow('List', '-', true);
    }

    return '<div class="detail-row">'
      + '<div class="detail-label">List</div>'
      + '<div class="detail-value"><div class="detail-chip-list">'
      + components.map(function (name) {
        return '<span class="detail-chip">' + escapeHtml(name) + '</span>';
      }).join('')
      + '</div></div>'
      + '</div>';
  }

  function formatXY(value) {
    if (!value) {
      return '-';
    }
    return 'x: ' + formatNumber(value.x) + ', y: ' + formatNumber(value.y);
  }

  function formatSize(value) {
    if (!value) {
      return '-';
    }
    return 'w: ' + formatNumber(value.width) + ', h: ' + formatNumber(value.height);
  }

  function formatBool(value) {
    return value ? 'true' : 'false';
  }

  function formatNumber(value) {
    return value === undefined || value === null || value === '' ? '-' : String(value);
  }

  function flashSelected() {
    if (!state.selectedId) {
      return;
    }
    executeInGame('window.__CocosRealtimeTreeProbe.flash(' + JSON.stringify(state.selectedId) + ');').catch(showError);
  }

  function expandAll() {
    visitTree(state.tree, function (node) {
      state.expanded[node.id] = true;
    });
    renderTree();
  }

  function collapseAll() {
    state.expanded = {};
    if (state.tree) {
      state.expanded[state.tree.id] = true;
    }
    renderTree();
  }

  function visitTree(node, visitor) {
    if (!node) {
      return;
    }
    visitor(node);
    (node.children || []).forEach(function (child) {
      visitTree(child, visitor);
    });
  }

  function isWebViewElement() {
    return !!(el.gameView && el.gameView.tagName && el.gameView.tagName.toLowerCase() === 'webview');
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
    var sessionId = findRuntimeSessionId();
    if (sessionId) {
      return Promise.resolve(sessionId);
    }

    return ensureDebuggerAttached().then(function () {
      state.debuggerContexts = [];
      state.debuggerFrames = [];
      state.debuggerTargets = [];
      state.debuggerSessions = {};
      return sendDebuggerCommand('Page.enable', {}).catch(function () {
        return null;
      });
    }).then(function () {
      return sendDebuggerCommand('Runtime.enable', {}).catch(function () {
        return null;
      });
    }).then(function () {
      return sendDebuggerCommand('Target.setDiscoverTargets', {
        discover: true
      }).catch(function () {
        return null;
      });
    }).then(function () {
      return sendDebuggerCommand('Target.setAutoAttach', {
        autoAttach: true,
        waitForDebuggerOnStart: false,
        flatten: true
      }).catch(function () {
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
    }).catch(function () {
      state.debuggerTargets = [];
      return [];
    });
  }

  function refreshDebuggerFrames() {
    return sendDebuggerCommand('Page.getFrameTree', {}).then(function (result) {
      state.debuggerFrames = flattenFrameTree(result && result.frameTree, []);
      return state.debuggerFrames;
    }).catch(function () {
      state.debuggerFrames = [];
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
      throw new Error('Unable to find Cocos runtime target for ' + getRuntimeUrlForMatch() + '.');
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

    return sendSessionDebuggerCommand(sessionId, 'Page.enable', {}).catch(function () {
      return null;
    }).then(function () {
      return sendSessionDebuggerCommand(sessionId, 'Runtime.enable', {}).catch(function () {
        return null;
      });
    }).then(function () {
      return applyNetworkProfileToSession(sessionId).catch(function () {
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

  function readProjectSettings() {
    var fallback = {
      width: 750,
      height: 1334,
      previewPort: 7456
    };
    var settingsPath = path.resolve(__dirname, '..', '..', 'settings', 'project.json');

    try {
      var json = JSON.parse(fs.readFileSync(settingsPath, 'utf8'));
      var simulator = json['simulator-resolution'] || {};
      var width = toDeviceInt(json['design-resolution-width'], 0) || toDeviceInt(simulator.width, fallback.width);
      var height = toDeviceInt(json['design-resolution-height'], 0) || toDeviceInt(simulator.height, fallback.height);
      return {
        width: width || fallback.width,
        height: height || fallback.height,
        previewPort: parseInt(json['preview-port'], 10) || fallback.previewPort
      };
    } catch (error) {
      return fallback;
    }
  }

  function restoreDevice() {
    var saved = null;

    try {
      saved = JSON.parse(localStorage.getItem('cocos-realtime-tree.device') || 'null');
    } catch (error) {
      saved = null;
    }

    if (saved && validSize(saved.width, saved.height)) {
      state.device.width = toDeviceInt(saved.width, projectSettings.width);
      state.device.height = toDeviceInt(saved.height, projectSettings.height);
    }

    syncDeviceInputs();
    applyDeviceSize(false);
  }

  function restoreDisplaySettings() {
    var saved = null;

    try {
      saved = JSON.parse(localStorage.getItem('cocos-realtime-tree.display') || 'null');
    } catch (error) {
      saved = null;
    }

    if (saved && validDisplayMode(saved.mode)) {
      state.display.mode = saved.mode;
    }

    el.fitModeSelect.value = state.display.mode;
  }

  function restoreNetworkSettings() {
    var saved = null;

    try {
      saved = JSON.parse(localStorage.getItem('cocos-realtime-tree.network') || 'null');
    } catch (error) {
      saved = null;
    }

    if (saved && validNetworkMode(saved.mode)) {
      state.network.mode = saved.mode;
    }

    el.networkModeSelect.value = state.network.mode;
    applyDeviceSize(false);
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
    applyDeviceSize(true);
  }

  function syncDeviceInputs() {
    el.deviceWidth.value = state.device.width;
    el.deviceHeight.value = state.device.height;
  }

  function saveDeviceSettings() {
    try {
      localStorage.setItem('cocos-realtime-tree.device', JSON.stringify({
        width: state.device.width,
        height: state.device.height
      }));
    } catch (error) {
    }
  }

  function saveDisplaySettings() {
    try {
      localStorage.setItem('cocos-realtime-tree.display', JSON.stringify({
        mode: state.display.mode
      }));
    } catch (error) {
    }
  }

  function saveNetworkSettings() {
    try {
      localStorage.setItem('cocos-realtime-tree.network', JSON.stringify({
        mode: state.network.mode
      }));
    } catch (error) {
    }
  }

  function applyDeviceSize(notifyResize) {
    if (!el.deviceFrame || !el.deviceShell || !el.gameView || !el.gameStage) {
      return;
    }

    var width = state.device.width;
    var height = state.device.height;
    var scale = getDisplayScale(width, height);
    var shellWidth = Math.max(1, Math.ceil(width * scale));
    var shellHeight = Math.max(1, Math.ceil(height * scale));

    state.display.scale = scale;
    el.gameStage.classList.toggle('fit-view', state.display.mode === 'view');
    el.deviceShell.style.width = shellWidth + 'px';
    el.deviceShell.style.height = shellHeight + 'px';
    el.deviceFrame.style.width = width + 'px';
    el.deviceFrame.style.height = height + 'px';
    el.deviceFrame.style.transform = scale === 1 ? '' : 'scale(' + scale + ')';
    el.gameView.style.width = width + 'px';
    el.gameView.style.height = height + 'px';
    el.gameView.style.minWidth = width + 'px';
    el.gameView.style.minHeight = height + 'px';
    el.gameView.style.maxWidth = width + 'px';
    el.gameView.style.maxHeight = height + 'px';
    el.gameView.setAttribute('autosize', 'on');
    el.gameView.setAttribute('width', String(width));
    el.gameView.setAttribute('height', String(height));
    el.gameView.setAttribute('minwidth', String(width));
    el.gameView.setAttribute('minheight', String(height));
    el.gameView.setAttribute('maxwidth', String(width));
    el.gameView.setAttribute('maxheight', String(height));
    el.gameHint.textContent = 'Device: ' + width + ' x ' + height
      + ' | Display: ' + formatScalePercent(scale) + ' ' + formatDisplayMode(state.display.mode)
      + ' | Net: ' + formatNetworkMode(state.network.mode)
      + ' | Project: ' + projectSettings.width + ' x ' + projectSettings.height
      + ' | URL port: ' + projectSettings.previewPort;
    applyWebContentsSize(width, height);

    if (notifyResize) {
      applyGameViewportWithRetry(6, 120);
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

    try {
      if (typeof el.gameView.setZoomFactor === 'function') {
        el.gameView.setZoomFactor(1);
      }
    } catch (error) {
    }

    try {
      if (typeof el.gameView.getWebContents === 'function') {
        webContents = el.gameView.getWebContents();
      }
    } catch (error) {
      webContents = null;
    }

    if (!webContents) {
      return;
    }

    try {
      if (typeof webContents.setZoomFactor === 'function') {
        webContents.setZoomFactor(1);
      }
      if (typeof webContents.setSize === 'function') {
        webContents.setSize({
          normal: {
            width: width,
            height: height
          }
        });
      }
      if (typeof webContents.disableDeviceEmulation === 'function') {
        webContents.disableDeviceEmulation();
      }
    } catch (error) {
    }
  }

  function applyGameViewportWithRetry(attempts, delayMs) {
    return applyGameViewport().catch(function () {
      if (attempts <= 1) {
        return null;
      }
      return new Promise(function (resolve) {
        setTimeout(resolve, delayMs);
      }).then(function () {
        return applyGameViewportWithRetry(attempts - 1, delayMs);
      });
    });
  }

  function applyGameViewport() {
    return executeInGame(buildViewportScript(state.device.width, state.device.height)).then(function (metrics) {
      if (metrics && metrics.ok) {
        el.gameHint.textContent = formatViewportHint(metrics);
      }
      return metrics;
    });
  }

  function formatScalePercent(scale) {
    return Math.round((Number(scale) || 0) * 100) + '%';
  }

  function formatDisplayMode(mode) {
    if (mode === 'width') {
      return 'Width';
    }
    if (mode === 'none') {
      return '100%';
    }
    return 'View';
  }

  function formatNetworkMode(mode) {
    if (mode === 'offline') {
      return 'Offline';
    }
    if (mode === 'slow') {
      return 'Slow';
    }
    return 'Normal';
  }

  function formatViewportHint(metrics) {
    return 'Device: ' + metrics.targetWidth + ' x ' + metrics.targetHeight
      + ' | Display: ' + formatScalePercent(state.display.scale) + ' ' + formatDisplayMode(state.display.mode)
      + ' | Net: ' + formatNetworkMode(state.network.mode)
      + ' | inner: ' + metrics.innerWidth + ' x ' + metrics.innerHeight
      + ' | canvas: ' + metrics.canvasCssWidth + ' x ' + metrics.canvasCssHeight
      + ' / buffer ' + metrics.canvasWidth + ' x ' + metrics.canvasHeight
      + ' | Project: ' + metrics.projectWidth + ' x ' + metrics.projectHeight
      + ' | URL port: ' + metrics.previewPort;
  }

  function buildViewportScript(width, height) {
    return [
      '(function (width, height) {',
      '  function px(value) { return value + "px"; }',
      '  function applySize(element) {',
      '    if (!element || !element.style) return;',
      '    element.style.width = px(width);',
      '    element.style.height = px(height);',
      '    element.style.minWidth = px(width);',
      '    element.style.minHeight = px(height);',
      '    element.style.maxWidth = "none";',
      '    element.style.maxHeight = "none";',
      '    element.style.margin = "0";',
      '    element.style.padding = "0";',
      '    element.style.transform = "none";',
      '    element.style.zoom = "1";',
      '  }',
      '  function applyCanvasSize() {',
      '    Array.prototype.forEach.call(document.querySelectorAll("canvas"), function (canvas) {',
      '      applySize(canvas);',
      '      canvas.width = width;',
      '      canvas.height = height;',
      '    });',
      '  }',
      '  document.documentElement.style.margin = "0";',
      '  document.documentElement.style.padding = "0";',
      '  document.documentElement.style.width = px(width);',
      '  document.documentElement.style.height = px(height);',
      '  document.body.style.margin = "0";',
      '  document.body.style.padding = "0";',
      '  document.body.style.width = px(width);',
      '  document.body.style.height = px(height);',
      '  document.body.style.overflow = "hidden";',
      '  ["GameDiv", "Cocos2dGameContainer", "GameCanvas"].forEach(function (id) {',
      '    applySize(document.getElementById(id));',
      '  });',
      '  applyCanvasSize();',
      '  if (window.cc && cc.view) {',
      '    try { cc.view.resizeWithBrowserSize(false); } catch (error) {}',
      '    try { cc.view.enableRetina(false); } catch (error) {}',
      '    try { cc.view.setFrameSize(width, height); } catch (error) {}',
      '    try { if (cc.view._resizeEvent) cc.view._resizeEvent(); } catch (error) {}',
      '  }',
      '  applyCanvasSize();',
      '  var event;',
      '  if (typeof Event === "function") {',
      '    event = new Event("resize");',
      '  } else {',
      '    event = document.createEvent("Event");',
      '    event.initEvent("resize", true, true);',
      '  }',
      '  window.dispatchEvent(event);',
      '  var canvas = document.querySelector("canvas");',
      '  return {',
      '    ok: true,',
      '    targetWidth: width,',
      '    targetHeight: height,',
      '    innerWidth: window.innerWidth,',
      '    innerHeight: window.innerHeight,',
      '    canvasWidth: canvas ? canvas.width : 0,',
      '    canvasHeight: canvas ? canvas.height : 0,',
      '    canvasCssWidth: canvas ? canvas.clientWidth : 0,',
      '    canvasCssHeight: canvas ? canvas.clientHeight : 0,',
      '    projectWidth: ' + JSON.stringify(projectSettings.width) + ',',
      '    projectHeight: ' + JSON.stringify(projectSettings.height) + ',',
      '    previewPort: ' + JSON.stringify(projectSettings.previewPort) + ',',
      '    href: String(location.href)',
      '  };',
      '})(' + JSON.stringify(width) + ', ' + JSON.stringify(height) + ');'
    ].join('\n');
  }

  function toDeviceInt(value, fallback) {
    var number = parseInt(value, 10);
    return number > 0 ? number : fallback;
  }

  function validSize(width, height) {
    return width > 0 && height > 0 && width <= 10000 && height <= 10000;
  }

  function validDisplayMode(mode) {
    return mode === 'view' || mode === 'width' || mode === 'none';
  }

  function validNetworkMode(mode) {
    return mode === 'normal' || mode === 'slow' || mode === 'offline';
  }

  function applySelectedNetworkMode() {
    return ensureDebuggerAttached().then(function () {
      return applyNetworkProfileToRoot().catch(function () {
        return null;
      });
    }).then(function () {
      var sessionId = findRuntimeSessionId();
      if (!sessionId) {
        return ensureDebuggerReady().then(function (runtimeSessionId) {
          return applyNetworkProfileToSession(runtimeSessionId);
        }).catch(function (error) {
          var text = errorToString(error);
          if (text.indexOf('Unable to find Cocos runtime target') !== -1 || text.indexOf('Runtime debugger session is unavailable') !== -1) {
            return null;
          }
          throw error;
        });
      }
      return applyNetworkProfileToSession(sessionId);
    }).then(function () {
      addLog('log', 'Network mode: ' + formatNetworkMode(state.network.mode));
      setStatus('Network mode set to ' + formatNetworkMode(state.network.mode) + '.', 'ok');
    });
  }

  function applyNetworkProfileToRoot() {
    return sendDebuggerCommand('Network.enable', {}).catch(function () {
      return null;
    }).then(function () {
      return sendDebuggerCommand('Network.emulateNetworkConditions', getNetworkProfile(state.network.mode));
    });
  }

  function applyNetworkProfileToSession(sessionId) {
    if (!sessionId) {
      return Promise.resolve(null);
    }

    return sendSessionDebuggerCommand(sessionId, 'Network.enable', {}).catch(function () {
      return null;
    }).then(function () {
      return sendSessionDebuggerCommand(sessionId, 'Network.emulateNetworkConditions', getNetworkProfile(state.network.mode));
    });
  }

  function getNetworkProfile(mode) {
    if (mode === 'offline') {
      return {
        offline: true,
        latency: 0,
        downloadThroughput: 0,
        uploadThroughput: 0,
        connectionType: 'none'
      };
    }

    if (mode === 'slow') {
      return {
        offline: false,
        latency: 400,
        downloadThroughput: 64 * 1024,
        uploadThroughput: 32 * 1024,
        connectionType: 'cellular3g'
      };
    }

    return {
      offline: false,
      latency: 0,
      downloadThroughput: -1,
      uploadThroughput: -1,
      connectionType: 'wifi'
    };
  }

  function closest(target, className) {
    while (target && target !== document) {
      if (target.classList && target.classList.contains(className)) {
        return target;
      }
      target = target.parentNode;
    }
    return null;
  }

  function setStatus(text, kind) {
    el.status.textContent = text;
    el.status.className = 'status' + (kind ? ' ' + kind : '');
  }

  function showError(error) {
    var text = error && error.message || String(error);
    addLog('error', text);
    setStatus(text, 'error');
  }

  function addLog(kind, text) {
    if (text === undefined) {
      text = kind;
      kind = 'log';
    }

    state.logs.push({
      kind: normalizeLogLevel(kind),
      text: text,
      time: new Date().toLocaleTimeString()
    });
    if (state.logs.length > 300) {
      state.logs.splice(0, state.logs.length - 300);
    }
    renderLogs();
  }

  function renderLogs() {
    syncLogFilterButtons();
    el.logOutput.innerHTML = state.logs.filter(function (item) {
      return !!state.logFilters[item.kind];
    }).map(formatLogLineHtml).join('');
    el.logOutput.scrollTop = el.logOutput.scrollHeight;
  }

  function copyLogs() {
    var text = state.logs.filter(function (item) {
      return !!state.logFilters[item.kind];
    }).map(formatLogLine).join('\n') || '';
    if (!text) {
      setStatus('No logs to copy.', 'warn');
      return;
    }

    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(text).then(function () {
          setStatus('Logs copied to clipboard (' + state.logs.length + ' lines).', 'ok');
        }).catch(function () {
          fallbackCopyLogs(text);
        });
      } else {
        fallbackCopyLogs(text);
      }
    } catch (error) {
      fallbackCopyLogs(text);
    }
  }

  function fallbackCopyLogs(text) {
    try {
      var textarea = document.createElement('textarea');
      textarea.value = text;
      textarea.style.position = 'fixed';
      textarea.style.left = '-9999px';
      textarea.style.top = '-9999px';
      document.body.appendChild(textarea);
      textarea.select();
      document.execCommand('copy');
      document.body.removeChild(textarea);
      setStatus('Logs copied to clipboard (' + state.logs.length + ' lines).', 'ok');
    } catch (error) {
      showError(new Error('Failed to copy logs: ' + error.message));
    }
  }

  function formatTime(isoTime) {
    try {
      return new Date(isoTime).toLocaleTimeString();
    } catch (error) {
      return isoTime || '';
    }
  }

  function delay(ms) {
    return new Promise(function (resolve) {
      setTimeout(resolve, ms);
    });
  }

  function toggleLogFilter(kind) {
    state.logFilters[kind] = !state.logFilters[kind];
    renderLogs();
  }

  function syncLogFilterButtons() {
    syncLogFilterButton(el.logFilterLogBtn, state.logFilters.log);
    syncLogFilterButton(el.logFilterWarnBtn, state.logFilters.warn);
    syncLogFilterButton(el.logFilterErrorBtn, state.logFilters.error);
  }

  function syncLogFilterButton(button, active) {
    if (!button || !button.classList) {
      return;
    }
    button.classList.toggle('active', !!active);
  }

  function normalizeLogLevel(kind) {
    if (kind === 'warn') {
      return 'warn';
    }
    if (kind === 'error') {
      return 'error';
    }
    return 'log';
  }

  function formatLogLine(item) {
    var prefix = item.kind === 'warn' ? 'WARN' : item.kind === 'error' ? 'ERROR' : 'LOG';
    return '[' + item.time + '] [' + prefix + '] ' + item.text;
  }

  function formatLogLineHtml(item) {
    return '<div class="log-line log-line-' + escapeAttr(item.kind) + '">'
      + escapeHtml(formatLogLine(item))
      + '</div>';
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

  function errorToString(error) {
    if (!error) {
      return '';
    }
    return error.message || String(error);
  }
})();
