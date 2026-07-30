'use strict';

const { ipcRenderer } = require('electron');

const state = {
  view: 'large',
  search: '',
  scanning: false,
  data: { unused: [], large: [], duplicate: [], summary: {} }
};
const el = {};

document.addEventListener('DOMContentLoaded', init);

function init() {
  el.status = document.getElementById('status');
  el.scanBtn = document.getElementById('scanBtn');
  el.thresholdInput = document.getElementById('thresholdInput');
  el.searchInput = document.getElementById('searchInput');
  el.notice = document.getElementById('notice');
  el.tableHead = document.getElementById('tableHead');
  el.tableBody = document.getElementById('tableBody');
  el.unusedCount = document.getElementById('unusedCount');
  el.largeCount = document.getElementById('largeCount');
  el.duplicateCount = document.getElementById('duplicateCount');
  el.tabs = Array.prototype.slice.call(document.querySelectorAll('.tab'));

  el.scanBtn.addEventListener('click', scan);
  el.thresholdInput.addEventListener('change', scan);
  el.searchInput.addEventListener('input', event => {
    state.search = event.target.value.trim().toLowerCase();
    render();
  });
  el.tabs.forEach(tab => tab.addEventListener('click', () => {
    state.view = tab.getAttribute('data-view');
    el.tabs.forEach(item => item.classList.toggle('active', item === tab));
    render();
  }));
  el.tableBody.addEventListener('click', event => {
    const target = event.target.closest('[data-uuid]');
    if (target && target.getAttribute('data-uuid')) ipcRenderer.send('resource-audit:locate', target.getAttribute('data-uuid'));
  });
  ipcRenderer.on('resource-audit:scan-result', onScanResult);
  scan();
}

function scan() {
  if (state.scanning) return;
  const parsedThreshold = Number(el.thresholdInput.value);
  const thresholdMb = Number.isFinite(parsedThreshold) && parsedThreshold >= 0 ? parsedThreshold : 1;
  el.thresholdInput.value = String(thresholdMb);
  state.scanning = true;
  el.scanBtn.disabled = true;
  setStatus('扫描中：正在检查引用、文件大小和重复内容…');
  ipcRenderer.send('resource-audit:scan', { thresholdMb });
}

function onScanResult(event, response) {
  state.scanning = false;
  el.scanBtn.disabled = false;
  if (!response || !response.ok) {
    setStatus(response && response.error || '扫描失败。', true);
    return;
  }
  state.data = response.data;
  el.unusedCount.textContent = state.data.unused.length;
  el.largeCount.textContent = state.data.large.length;
  el.duplicateCount.textContent = state.data.duplicate.length;
  const summary = state.data.summary;
  setStatus(`已扫描 ${summary.files} 个文件，共 ${formatBytes(summary.bytes)}；重复内容可节省约 ${formatBytes(summary.wastedBytes)}。`);
  render();
}

function render() {
  if (state.view === 'unused') return renderUnused();
  if (state.view === 'duplicate') return renderDuplicate();
  renderLarge();
}

function renderUnused() {
  el.notice.textContent = '仅表示未发现静态 UUID 或明确资源路径引用；动态拼接、配置表和远程加载可能无法识别，请勿据此直接删除。';
  renderAssetTable(filterAssets(state.data.unused), true);
}

function renderLarge() {
  el.notice.textContent = `按实体源文件磁盘大小统计，当前阈值 ${state.data.thresholdMb || el.thresholdInput.value} MB；导入子资源不重复计数。`;
  renderAssetTable(filterAssets(state.data.large), false);
}

function renderDuplicate() {
  el.notice.textContent = '只显示内容完全相同的实体文件；删除或替换前仍需核对各自 .meta 导入配置和 UUID 引用。';
  const groups = (state.data.duplicate || []).filter(group => {
    if (!state.search) return true;
    return group.files.some(file => searchable(file).includes(state.search));
  });
  el.tableHead.innerHTML = '<tr><th class="col-name">重复组</th><th class="col-path">文件位置</th><th class="col-type">数量</th><th class="col-size">可节省</th></tr>';
  el.tableBody.innerHTML = groups.length ? groups.map(group => {
    const files = group.files.map(file => locateButton(file)).join('');
    return `<tr><td><div>${escapeHtml(group.hash.slice(0, 12))}</div><div class="sub">每个 ${formatBytes(group.size)}</div></td><td><div class="path-list">${files}</div></td><td>${group.count}</td><td class="col-size">${formatBytes(group.wasted)}</td></tr>`;
  }).join('') : emptyRow('没有符合条件的重复文件。', 4);
}

function renderAssetTable(assets, showReason) {
  el.tableHead.innerHTML = '<tr><th class="col-name">文件名</th><th class="col-path">点击定位</th><th class="col-type">类型</th><th class="col-size">占用</th></tr>';
  el.tableBody.innerHTML = assets.length ? assets.map(asset => {
    const detail = asset.width && asset.height ? `${asset.width} × ${asset.height}` : showReason ? asset.reason : '';
    return `<tr><td>${locateName(asset)}${detail ? `<div class="sub">${escapeHtml(detail)}</div>` : ''}</td><td>${locatePath(asset)}</td><td>${escapeHtml(asset.extension)}</td><td class="col-size">${formatBytes(asset.size)}</td></tr>`;
  }).join('') : emptyRow('没有符合条件的文件。', 4);
}

function filterAssets(assets) {
  if (!state.search) return assets || [];
  return (assets || []).filter(asset => searchable(asset).includes(state.search));
}

function searchable(asset) {
  return `${asset.name || ''} ${asset.dbUrl || ''} ${asset.extension || ''}`.toLowerCase();
}

function locateButton(asset) {
  return `<button class="locate" data-uuid="${escapeHtml(asset.uuid)}">${escapeHtml(asset.dbUrl)}</button>`;
}

function locateName(asset) {
  return asset.uuid ? `<button class="locate" data-uuid="${escapeHtml(asset.uuid)}">${escapeHtml(asset.name)}</button>` : escapeHtml(asset.name);
}

function locatePath(asset) {
  return asset.uuid ? `<button class="locate" data-uuid="${escapeHtml(asset.uuid)}">${escapeHtml(asset.dbUrl)}</button>` : escapeHtml(asset.dbUrl);
}

function emptyRow(text, columns) {
  return `<tr><td colspan="${columns}" class="empty">${escapeHtml(text)}</td></tr>`;
}

function formatBytes(value) {
  let size = Number(value) || 0;
  const units = ['B', 'KB', 'MB', 'GB'];
  let index = 0;
  while (size >= 1024 && index < units.length - 1) {
    size /= 1024;
    index += 1;
  }
  return `${index === 0 || size >= 100 ? size.toFixed(0) : size.toFixed(2)} ${units[index]}`;
}

function setStatus(text, error) {
  el.status.textContent = text;
  el.status.className = `status${error ? ' error' : ''}`;
}

function escapeHtml(value) {
  return String(value == null ? '' : value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}
