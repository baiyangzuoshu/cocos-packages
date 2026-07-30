'use strict';

const path = require('path');
const packageInfo = require('./package.json');

let win = null;

function getNativeWindow(editorWindow) {
  return editorWindow && (editorWindow.nativeWin || editorWindow);
}

function showWindow() {
  if (win) {
    win.show();
    win.focus();
    return;
  }

  const editorWindow = new Editor.Window('Memory Leak Inspector', {
    width: 1180,
    height: 760,
    minWidth: 900,
    minHeight: 620,
    title: `Memory Leak Inspector v${packageInfo.version}`,
    backgroundColor: '#14171b',
    useContentSize: true,
    enablePreferredSizeMode: false,
    preferredSizeMode: false,
    webPreferences: {
      nodeIntegration: true,
      contextIsolation: false,
      sandbox: false,
      webSecurity: false,
      allowRunningInsecureContent: true,
      devTools: true
    }
  });

  win = getNativeWindow(editorWindow);
  try {
    win.setMenu(null);
    win.setMenuBarVisibility(false);
  } catch (error) {
  }

  win.on('ready-to-show', () => win && win.show());
  win.on('closed', () => { win = null; });
  win.loadURL(`file://${path.join(__dirname, 'index.html')}`);
}

module.exports = {
  load() {},
  unload() {
    if (win) {
      win.close();
      win = null;
    }
  },
  messages: {
    open() {
      showWindow();
    }
  }
};
