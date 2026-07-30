;(function () {
  'use strict';

  var fs = require('fs');
  var path = require('path');
  var probeSource = fs.readFileSync(path.join(__dirname, 'runtime-probe.js'), 'utf8');
  var buildSnapshotDiff = require('./snapshot-diff').buildSnapshotDiff;
  var electron = require('electron');
  var clipboard = electron.clipboard || (electron.remote && electron.remote.clipboard) || null;
  var logs = [];
  var snapshotA = null;
  var snapshotB = null;
  var runtimeReady = false;
  var el = {};

  document.addEventListener('DOMContentLoaded', function () {
    el.status = document.getElementById('status');
    el.urlInput = document.getElementById('urlInput');
    el.openBtn = document.getElementById('openBtn');
    el.snapshotABtn = document.getElementById('snapshotABtn');
    el.snapshotBBtn = document.getElementById('snapshotBBtn');
    el.gameView = document.getElementById('gameView');
    el.heap = document.getElementById('heap');
    el.assets = document.getElementById('assets');
    el.refPositive = document.getElementById('refPositive');
    el.refZero = document.getElementById('refZero');
    el.nodes = document.getElementById('nodes');
    el.components = document.getElementById('components');
    el.note = document.getElementById('note');
    el.diffPanel = document.getElementById('diffPanel');
    el.copyLogsBtn = document.getElementById('copyLogsBtn');
    el.clearLogsBtn = document.getElementById('clearLogsBtn');
    el.logOutput = document.getElementById('logOutput');

    el.openBtn.addEventListener('click', openRuntime);
    el.snapshotABtn.addEventListener('click', function () { takeSnapshot('A'); });
    el.snapshotBBtn.addEventListener('click', function () { takeSnapshot('B'); });
    el.copyLogsBtn.addEventListener('click', copyLogs);
    el.clearLogsBtn.addEventListener('click', clearLogs);
    el.gameView.addEventListener('load', function () {
      runtimeReady = true;
      updateSnapshotButtons();
      setStatus('Runtime ready. Capture Snapshot A.', 'ok');
      addLog('info', 'Runtime iframe loaded.', { url: getRuntimeUrl() });
    });
    el.gameView.addEventListener('error', function () {
      runtimeReady = false;
      updateSnapshotButtons();
      setStatus('Runtime load failed.', 'error');
      addLog('error', 'Runtime iframe load failed.', { url: el.gameView.src });
    });
    addLog('info', 'Memory Leak Inspector initialized.');
  });

  function openRuntime() {
    var url = el.urlInput.value.trim();
    try {
      var parsed = new URL(url);
      if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
        throw new Error('Unsupported protocol.');
      }
    } catch (error) {
      setStatus('Enter a valid http(s) preview URL.', 'error');
      addLog('error', 'Invalid preview URL.', { url: url, error: error.message || String(error) });
      return;
    }
    resetSnapshots();
    runtimeReady = false;
    updateSnapshotButtons();
    setStatus('Loading runtime...', 'warn');
    addLog('info', 'Opening runtime.', { url: url });
    el.gameView.src = url;
  }

  function takeSnapshot(slot) {
    if (slot === 'B' && !snapshotA) {
      return;
    }
    el.snapshotABtn.disabled = true;
    el.snapshotBBtn.disabled = true;
    setStatus('Capturing Snapshot ' + slot + '...', 'warn');
    addLog('info', 'Snapshot ' + slot + ' requested.');
    executeInRuntime('(function () {\n' + probeSource + '\nreturn JSON.stringify(window.__MemoryLeakInspectorProbe.capture());\n})()')
      .then(function (payload) {
        var snapshot = JSON.parse(payload);
        if (!snapshot || !snapshot.ok) {
          throw new Error(snapshot && snapshot.error || 'Snapshot failed.');
        }
        if (slot === 'A') {
          snapshotA = snapshot;
          snapshotB = null;
          hideDiff();
        } else {
          snapshotB = snapshot;
          renderDiff(buildSnapshotDiff(snapshotA, snapshotB));
        }
        renderSnapshot(snapshot);
        addLog('info', 'Snapshot ' + slot + ' captured.', snapshot.summary);
        setStatus(slot === 'A'
          ? 'Snapshot A captured. Operate the game, then capture B.'
          : 'Snapshot A → B comparison ready.', 'ok');
      })
      .catch(function (error) {
        addLog('error', 'Snapshot failed.', { error: error.message || String(error) });
        setStatus(error.message || String(error), 'error');
      })
      .then(function () {
        updateSnapshotButtons();
      });
  }

  function resetSnapshots() {
    snapshotA = null;
    snapshotB = null;
    hideDiff();
  }

  function updateSnapshotButtons() {
    el.snapshotABtn.disabled = !runtimeReady;
    el.snapshotBBtn.disabled = !runtimeReady || !snapshotA;
  }

  function executeInRuntime(code) {
    return new Promise(function (resolve, reject) {
      var settled = false;
      var timer = setTimeout(function () {
        finish(reject, new Error('Runtime execution timed out.'));
      }, 10000);

      function finish(done, value) {
        if (settled) {
          return;
        }
        settled = true;
        clearTimeout(timer);
        done(value);
      }

      try {
        var runtime = el.gameView.contentWindow;
        if (!runtime) {
          throw new Error('Runtime iframe is unavailable.');
        }
        finish(resolve, runtime.eval(code));
      } catch (error) {
        finish(reject, error);
      }
    });
  }

  function renderSnapshot(snapshot) {
    var summary = snapshot.summary;
    el.heap.textContent = formatBytes(summary.usedJSHeapSize);
    el.assets.textContent = summary.assetTotal;
    el.refPositive.textContent = summary.refPositive;
    el.refZero.textContent = summary.refZero;
    el.nodes.textContent = summary.nodeTotal;
    el.components.textContent = summary.componentTotal;
    el.note.textContent = summary.refUnknown
      ? summary.refUnknown + ' assets do not expose refCount in this runtime.'
      : snapshotB ? 'Showing Snapshot B with its A → B comparison.' : 'Snapshot A is ready. Operate the game, then capture B.';
  }

  function renderDiff(rows) {
    el.diffPanel.className = 'diff-panel visible';
    el.diffPanel.innerHTML = '<div class="diff-title">Snapshot A → B</div><div class="diff-grid">' + rows.map(function (row) {
      return '<div><span>' + row.label + '</span><strong>' + formatDiffValue(row.before, row.bytes) + ' → ' + formatDiffValue(row.after, row.bytes) + '</strong><em class="' + (row.delta > 0 ? 'up' : row.delta < 0 ? 'down' : '') + '">' + formatDelta(row.delta, row.bytes) + '</em></div>';
    }).join('') + '</div>';
  }

  function hideDiff() {
    el.diffPanel.className = 'diff-panel';
    el.diffPanel.innerHTML = '';
  }

  function formatBytes(value) {
    if (typeof value !== 'number') {
      return 'Unavailable';
    }
    return (value / 1024 / 1024).toFixed(1) + ' MB';
  }

  function formatDiffValue(value, bytes) {
    if (typeof value !== 'number') {
      return '-';
    }
    return bytes ? formatBytes(value) : String(value);
  }

  function formatDelta(value, bytes) {
    if (typeof value !== 'number') {
      return '-';
    }
    var prefix = value > 0 ? '+' : '';
    return prefix + (bytes ? formatBytes(value) : String(value));
  }

  function setStatus(text, kind) {
    el.status.textContent = text;
    el.status.className = 'status' + (kind ? ' ' + kind : '');
  }

  function addLog(level, message, data) {
    logs.push({
      time: new Date().toLocaleTimeString(),
      level: level || 'info',
      message: message || '',
      data: data
    });
    if (logs.length > 300) {
      logs.splice(0, logs.length - 300);
    }
    renderLogs();
  }

  function renderLogs() {
    el.logOutput.textContent = logs.map(formatLog).join('\n');
    el.logOutput.scrollTop = el.logOutput.scrollHeight;
  }

  function formatLog(entry) {
    var text = '[' + entry.time + '] [' + entry.level.toUpperCase() + '] ' + entry.message;
    if (entry.data !== undefined) {
      try {
        text += ' ' + JSON.stringify(entry.data);
      } catch (error) {
        text += ' ' + String(entry.data);
      }
    }
    return text;
  }

  function copyLogs() {
    var text = logs.map(formatLog).join('\n');
    if (clipboard && clipboard.writeText) {
      clipboard.writeText(text);
      setStatus('Logs copied.', 'ok');
      return;
    }
    setStatus('Clipboard is unavailable.', 'error');
  }

  function clearLogs() {
    logs = [];
    renderLogs();
    setStatus('Logs cleared.', 'ok');
  }

  function getRuntimeUrl() {
    try {
      return el.gameView.contentWindow.location.href;
    } catch (error) {
      return el.gameView.src;
    }
  }
})();
