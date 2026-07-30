'use strict';

const path = require('path');

let win = null;
const packageInfo = require('./package.json');

function getNativeWindow(editorWindow) {
  return editorWindow && (editorWindow.nativeWin || editorWindow);
}

function showWindow() {
  if (win) {
    win.show();
    win.focus();
    return;
  }

  const editorWindow = new Editor.Window('Cocos Realtime Tree', {
    width: 1320,
    height: 780,
    minWidth: 1040,
    minHeight: 640,
    title: `Cocos Realtime Tree v${packageInfo.version}`,
    backgroundColor: '#121417',
    useContentSize: true,
    enablePreferredSizeMode: false,
    preferredSizeMode: false,
    webPreferences: {
      nodeIntegration: true,
      contextIsolation: false,
      enableRemoteModule: true,
      sandbox: false,
      webviewTag: true,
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

  win.on('ready-to-show', () => {
    if (win) {
      win.show();
    }
  });

  win.on('closed', () => {
    win = null;
  });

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
