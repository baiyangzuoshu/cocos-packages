'use strict';

const fs = require('fs');
const path = require('path');
const { BrowserWindow, dialog, ipcMain } = require('electron');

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

  const editorWindow = new Editor.Window('Cocos Package Obfuscator', {
    width: 860,
    height: 720,
    minWidth: 760,
    minHeight: 640,
    title: `Cocos Package Obfuscator v${packageInfo.version}`,
    backgroundColor: '#16181c',
    useContentSize: true,
    enablePreferredSizeMode: false,
    preferredSizeMode: false,
    webPreferences: {
      nodeIntegration: true,
      contextIsolation: false,
      enableRemoteModule: true,
      sandbox: false,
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

function loadObfuscator() {
  try {
    return require('javascript-obfuscator');
  } catch (error) {
    throw new Error('Missing dependency "javascript-obfuscator". Run "npm install" inside this package folder first.');
  }
}

function normalizePath(value) {
  const normalized = String(value || '').trim();
  return normalized ? path.resolve(normalized) : '';
}

function isInside(parentPath, childPath) {
  const relative = path.relative(parentPath, childPath);
  return !!relative && !relative.startsWith('..') && !path.isAbsolute(relative);
}

function ensureOutputPath(sourceDir, outputDir) {
  if (!sourceDir) {
    throw new Error('Source directory is required.');
  }

  if (!outputDir) {
    return `${sourceDir}_obfuscated`;
  }

  if (sourceDir === outputDir) {
    throw new Error('Output directory must be different from source directory.');
  }

  if (isInside(sourceDir, outputDir)) {
    throw new Error('Output directory cannot be nested inside source directory.');
  }

  return outputDir;
}

function ensureDirectory(dirPath) {
  fs.mkdirSync(dirPath, { recursive: true });
}

function shouldSkipDir(name) {
  return name === 'node_modules' || name === '.git' || name === '.svn' || name === '.hg';
}

function shouldObfuscateFile(filePath) {
  return path.extname(filePath).toLowerCase() === '.js';
}

function buildOptions(rawOptions) {
  const options = rawOptions || {};
  const reservedNamesInput = String(options.reservedNames || '')
    .split(/\r?\n|,/)
    .map((item) => item.trim())
    .filter(Boolean);

  return {
    compact: true,
    simplify: true,
    identifierNamesGenerator: 'hexadecimal',
    stringArray: options.stringArray !== false,
    stringArrayThreshold: clampNumber(options.stringArrayThreshold, 0, 1, 0.75),
    controlFlowFlattening: !!options.controlFlowFlattening,
    controlFlowFlatteningThreshold: clampNumber(options.controlFlowFlatteningThreshold, 0, 1, 0.2),
    selfDefending: !!options.selfDefending,
    disableConsoleOutput: !!options.disableConsoleOutput,
    renameGlobals: false,
    renameProperties: false,
    transformObjectKeys: false,
    unicodeEscapeSequence: false,
    reservedNames: reservedNamesInput
  };
}

function clampNumber(value, min, max, fallback) {
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) {
    return fallback;
  }
  return Math.min(max, Math.max(min, parsed));
}

function copyAndObfuscateTree(sourceDir, outputDir, options, stats) {
  const obfuscator = loadObfuscator();
  const entries = fs.readdirSync(sourceDir, { withFileTypes: true });

  ensureDirectory(outputDir);

  for (const entry of entries) {
    if (shouldSkipDir(entry.name)) {
      continue;
    }

    const sourcePath = path.join(sourceDir, entry.name);
    const outputPath = path.join(outputDir, entry.name);

    if (entry.isDirectory()) {
      copyAndObfuscateTree(sourcePath, outputPath, options, stats);
      continue;
    }

    if (!entry.isFile()) {
      continue;
    }

    if (shouldObfuscateFile(sourcePath)) {
      const sourceCode = fs.readFileSync(sourcePath, 'utf8');
      const result = obfuscator.obfuscate(sourceCode, options);
      fs.writeFileSync(outputPath, result.getObfuscatedCode(), 'utf8');
      stats.obfuscated += 1;
    } else {
      ensureDirectory(path.dirname(outputPath));
      fs.copyFileSync(sourcePath, outputPath);
      stats.copied += 1;
    }
  }
}

function obfuscatePackage(payload) {
  const sourceDir = normalizePath(payload && payload.sourceDir);
  const outputDir = ensureOutputPath(sourceDir, payload && payload.outputDir ? normalizePath(payload.outputDir) : '');
  const options = buildOptions(payload && payload.options);
  const stats = { obfuscated: 0, copied: 0 };

  if (!fs.existsSync(sourceDir) || !fs.statSync(sourceDir).isDirectory()) {
    throw new Error('Source directory does not exist or is not a directory.');
  }

  ensureDirectory(outputDir);
  copyAndObfuscateTree(sourceDir, outputDir, options, stats);

  return {
    sourceDir,
    outputDir,
    stats,
    options
  };
}

function chooseDirectory(defaultPath) {
  const selectedPaths = dialog.showOpenDialogSync(win, {
    title: 'Select Directory',
    defaultPath: defaultPath || path.join(Editor.Project.path, 'packages'),
    properties: ['openDirectory']
  });

  if (!selectedPaths || !selectedPaths.length) {
    return '';
  }

  return selectedPaths[0];
}

module.exports = {
  load() {
    ipcMain.on('cocos_package_obfuscator:choose-source', this.onChooseSource);
    ipcMain.on('cocos_package_obfuscator:choose-output', this.onChooseOutput);
    ipcMain.on('cocos_package_obfuscator:run', this.onRun);
  },

  unload() {
    ipcMain.removeListener('cocos_package_obfuscator:choose-source', this.onChooseSource);
    ipcMain.removeListener('cocos_package_obfuscator:choose-output', this.onChooseOutput);
    ipcMain.removeListener('cocos_package_obfuscator:run', this.onRun);

    if (win) {
      win.close();
      win = null;
    }
  },

  onChooseSource(event, currentPath) {
    event.returnValue = chooseDirectory(currentPath);
  },

  onChooseOutput(event, currentPath) {
    event.returnValue = chooseDirectory(currentPath);
  },

  onRun(event, payload) {
    try {
      event.returnValue = {
        ok: true,
        data: obfuscatePackage(payload)
      };
    } catch (error) {
      event.returnValue = {
        ok: false,
        error: error && error.message ? error.message : String(error)
      };
    }
  },

  messages: {
    open() {
      showWindow();
    }
  }
};
