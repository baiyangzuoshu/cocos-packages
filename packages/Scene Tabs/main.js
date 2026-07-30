'use strict';

const path = require('path');
const { BrowserWindow } = require('electron');

let installTimer = null;

function getMainWebContents() {
  const editorWindow = Editor.Window && Editor.Window.main;
  const nativeWindow = editorWindow && (
    editorWindow.nativeWin || editorWindow.win || editorWindow.browserWindow
  );
  if (nativeWindow && nativeWindow.webContents) return nativeWindow.webContents;

  const window = BrowserWindow.getAllWindows().find(item => (
    /^Cocos Creator\b/.test(item.getTitle())
  ));
  return window && window.webContents;
}

function runInMainWindow(method) {
  const webContents = getMainWebContents();
  if (!webContents) return;

  const rendererPath = JSON.stringify(path.join(__dirname, 'renderer.js'));
  const code = method === 'install'
    ? `(() => {
        const key = '__sceneTabsInlineRuntime__';
        if (window[key]) window[key].uninstall();
        if (Editor.Panel.find('scene-tabs')) Editor.Panel.close('scene-tabs');
        delete require.cache[require.resolve(${rendererPath})];
        require(${rendererPath}).install();
      })()`
    : `(() => {
        const runtime = window.__sceneTabsInlineRuntime__;
        if (runtime) runtime.uninstall();
      })()`;

  webContents.executeJavaScript(code).catch(error => Editor.error(error));
}

module.exports = {
  load() {
    installTimer = setTimeout(() => runInMainWindow('install'), 1000);
  },

  unload() {
    clearTimeout(installTimer);
    installTimer = null;
    runInMainWindow('uninstall');
  },

  messages: {
    'editor:ready'() {
      runInMainWindow('install');
    },

    open() {
      runInMainWindow('install');
    }
  }
};
