'use strict';

const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { addTab, makeTab, normalizeTabs, removeTab } = require('./tab-model');

const BAR_ID = 'scene-tabs-inline';
const RUNTIME_KEY = '__sceneTabsInlineRuntime__';
const STYLE_ID = 'scene-tabs-inline-style';
const ipcRenderer = process.argv.includes('--self-test')
  ? null
  : require('electron').ipcRenderer;

function escapeHtml(value) {
  return String(value == null ? '' : value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function findDeep(root, selector) {
  if (!root) return null;
  if (root.matches && root.matches(selector)) return root;

  if (root.shadowRoot) {
    const inShadow = findDeep(root.shadowRoot, selector);
    if (inShadow) return inShadow;
  }

  if (!root.querySelector) return null;
  const direct = root.querySelector(selector);
  if (direct) return direct;

  const elements = root.querySelectorAll('*');
  for (let index = 0; index < elements.length; index += 1) {
    if (!elements[index].shadowRoot) continue;
    const found = findDeep(elements[index].shadowRoot, selector);
    if (found) return found;
  }
  return null;
}

class SceneTabsRuntime {
  constructor() {
    this.active = '';
    this.bar = null;
    this.interval = null;
    this.styles = new Set();
    this.tabs = [];

    this.onBarClick = this.onBarClick.bind(this);
    this.onAssetDeleted = this.onAssetDeleted.bind(this);
    this.onSceneReady = this.onSceneReady.bind(this);
  }

  install() {
    this.load();
    this.createBar();
    this.ensureMounted();

    ipcRenderer.on('scene:ready', this.onSceneReady);
    ipcRenderer.on('scene:enter-prefab-edit-mode', this.onSceneReady);
    ipcRenderer.on('asset-db:assets-deleted', this.onAssetDeleted);

    // ponytail: Creator 2.4 has no public Scene-panel lifecycle hook.
    this.interval = setInterval(() => this.ensureMounted(), 500);

    Editor.Ipc.sendToPanel('scene', 'scene:query-hierarchy', (error, sceneID) => {
      if (!error) this.track(sceneID);
    });
  }

  uninstall() {
    clearInterval(this.interval);
    this.interval = null;

    ipcRenderer.removeListener('scene:ready', this.onSceneReady);
    ipcRenderer.removeListener('scene:enter-prefab-edit-mode', this.onSceneReady);
    ipcRenderer.removeListener('asset-db:assets-deleted', this.onAssetDeleted);

    if (this.bar) this.bar.remove();
    this.styles.forEach(style => style.remove());
    this.styles.clear();
    delete window[RUNTIME_KEY];
  }

  profilePath() {
    const projectPath = (Editor.Project && Editor.Project.path)
      || (Editor.projectInfo && Editor.projectInfo.path);
    if (!projectPath) throw new Error('Project path is unavailable');
    return path.join(projectPath, 'local', 'scene-tabs.json');
  }

  resolveUrl(uuid) {
    try {
      return Editor.assetdb.remote.uuidToUrl(uuid) || '';
    } catch (error) {
      return '';
    }
  }

  load() {
    let profile = {};
    try {
      profile = JSON.parse(fs.readFileSync(this.profilePath(), 'utf8'));
    } catch (error) {
      profile = {};
    }

    this.tabs = normalizeTabs(profile.tabs, uuid => this.resolveUrl(uuid));
    this.active = String(profile.active || '');
    if (!this.tabs.some(tab => tab.uuid === this.active)) this.active = '';
  }

  save() {
    const file = this.profilePath();
    try {
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file, JSON.stringify({
        tabs: this.tabs,
        active: this.active
      }, null, 2));
    } catch (error) {
      Editor.warn(`Scene Tabs profile save failed: ${error.message}`);
    }
  }

  createBar() {
    this.bar = document.createElement('div');
    this.bar.id = BAR_ID;
    this.bar.addEventListener('click', this.onBarClick);
    this.render();
  }

  ensureMounted() {
    const sceneFrame = Editor.Panel.find('scene');
    const sceneRoot = findDeep(sceneFrame, '#editor-scene');
    if (!sceneRoot) return;

    const oldBar = sceneRoot.querySelector(`#${BAR_ID}`);
    if (oldBar && oldBar !== this.bar) oldBar.remove();
    if (this.bar.parentNode !== sceneRoot) {
      sceneRoot.insertBefore(this.bar, sceneRoot.firstChild);
    }

    const root = sceneRoot.getRootNode();
    const styleHost = root.head || root;
    if (!styleHost.querySelector(`#${STYLE_ID}`)) {
      const style = document.createElement('style');
      style.id = STYLE_ID;
      style.textContent = `
        #${BAR_ID} {
          display: flex;
          flex: 0 0 36px;
          align-items: center;
          gap: 2px;
          box-sizing: border-box;
          min-width: 0;
          padding: 3px 4px;
          overflow-x: auto;
          overflow-y: hidden;
          border-bottom: 1px solid #171717;
          background: #252525;
          color: #bdbdbd;
          font: 12px Arial, sans-serif;
        }
        #${BAR_ID} .scene-tabs-tab {
          display: flex;
          flex: 0 0 auto;
          align-items: center;
          box-sizing: border-box;
          min-width: 86px;
          max-width: 190px;
          height: 29px;
          padding-left: 9px;
          border: 1px solid #3c3c3c;
          border-radius: 3px;
          background: #303030;
          cursor: pointer;
          user-select: none;
        }
        #${BAR_ID} .scene-tabs-tab:hover {
          background: #383838;
          color: #eee;
        }
        #${BAR_ID} .scene-tabs-tab.active {
          border-color: #4b8bc4;
          background: #3b5163;
          color: #fff;
        }
        #${BAR_ID} .scene-tabs-kind {
          margin-right: 6px;
          color: #8b9dad;
        }
        #${BAR_ID} .scene-tabs-name {
          flex: 1;
          overflow: hidden;
          text-overflow: ellipsis;
          white-space: nowrap;
        }
        #${BAR_ID} .scene-tabs-close {
          width: 24px;
          height: 27px;
          border: 0;
          background: transparent;
          color: #999;
          cursor: pointer;
        }
        #${BAR_ID} .scene-tabs-close:hover {
          color: #fff;
        }
        #${BAR_ID} .scene-tabs-empty {
          margin: auto;
          color: #777;
          white-space: nowrap;
        }
      `;
      styleHost.appendChild(style);
      this.styles.add(style);
    }
  }

  onSceneReady(event, uuid) {
    this.track(uuid);
  }

  onAssetDeleted(event, uuids) {
    (Array.isArray(uuids) ? uuids : []).forEach(uuid => this.remove(uuid));
  }

  onBarClick(event) {
    const close = event.target.closest('[data-close]');
    if (close) {
      event.stopPropagation();
      this.remove(close.getAttribute('data-close'));
      return;
    }

    const tab = event.target.closest('[data-uuid]');
    if (tab) this.open(tab.getAttribute('data-uuid'));
  }

  track(uuid) {
    const tab = makeTab(uuid, this.resolveUrl(uuid));
    if (!tab) return;
    this.tabs = addTab(this.tabs, tab);
    this.active = tab.uuid;
    this.save();
    this.render();
  }

  open(uuid) {
    const tab = this.tabs.find(item => item.uuid === uuid);
    if (!tab) return;

    this.active = tab.uuid;
    this.save();
    this.render();

    if (tab.type === 'prefab') {
      Editor.Ipc.sendToAll('scene:enter-prefab-edit-mode', uuid);
    } else {
      Editor.Ipc.sendToAll('scene:open-by-uuid', uuid);
    }
  }

  remove(uuid) {
    this.tabs = removeTab(this.tabs, uuid);
    if (this.active === uuid) this.active = '';
    this.save();
    this.render();
  }

  render() {
    if (!this.bar) return;
    if (!this.tabs.length) {
      this.bar.innerHTML = '<div class="scene-tabs-empty">打开 Scene 或 Prefab 后会自动生成标签</div>';
      return;
    }

    this.bar.innerHTML = this.tabs.map(tab => `
      <div class="scene-tabs-tab${tab.uuid === this.active ? ' active' : ''}"
           data-uuid="${escapeHtml(tab.uuid)}"
           title="${escapeHtml(tab.url)}">
        <span class="scene-tabs-kind">${tab.type === 'scene' ? 'S' : 'P'}</span>
        <span class="scene-tabs-name">${escapeHtml(tab.name)}</span>
        <button class="scene-tabs-close"
                data-close="${escapeHtml(tab.uuid)}"
                title="关闭">×</button>
      </div>
    `).join('');
  }
}

function install() {
  if (window[RUNTIME_KEY]) window[RUNTIME_KEY].uninstall();
  const runtime = new SceneTabsRuntime();
  window[RUNTIME_KEY] = runtime;
  runtime.install();
}

function uninstall() {
  if (window[RUNTIME_KEY]) window[RUNTIME_KEY].uninstall();
}

module.exports = { findDeep, install, uninstall };

if (require.main === module && process.argv.includes('--self-test')) {
  const target = { matches: selector => selector === '#target' };
  const shadowRoot = {
    querySelector: selector => (selector === '#target' ? target : null),
    querySelectorAll: () => []
  };
  const root = {
    querySelector: () => null,
    querySelectorAll: () => [{ shadowRoot }]
  };
  assert.strictEqual(findDeep(root, '#target'), target);
  assert.strictEqual(findDeep(null, '#target'), null);
  console.log('Scene Tabs renderer self-check passed.');
}
