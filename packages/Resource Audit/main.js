'use strict';

const assert = require('assert');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const packageInfo = require('./package.json');
const CHANNEL = {
  scan: 'resource-audit:scan',
  result: 'resource-audit:scan-result',
  locate: 'resource-audit:locate'
};
const UUID_RE = /\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/ig;
const QUOTED_RE = /["'`]([^"'`\r\n]{2,260})["'`]/g;
const TEXT_EXTENSIONS = new Set([
  '.anim', '.atlas', '.effect', '.fire', '.fnt', '.js', '.json', '.material',
  '.md', '.plist', '.prefab', '.proto', '.ts', '.txt', '.xml', '.yaml', '.yml'
]);
const UNUSED_EXCLUDED_EXTENSIONS = new Set(['.js', '.md', '.pac', '.proto', '.ts']);

let win = null;
let ipcMain = null;

function getNativeWindow(editorWindow) {
  return editorWindow && (editorWindow.nativeWin || editorWindow);
}

function showWindow() {
  if (win) {
    win.show();
    win.focus();
    return;
  }

  const editorWindow = new Editor.Window('Resource Audit', {
    width: 1050,
    height: 720,
    minWidth: 760,
    minHeight: 560,
    title: `Resource Audit v${packageInfo.version}`,
    backgroundColor: '#202124',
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
  win.on('ready-to-show', () => win && win.show());
  win.on('closed', () => { win = null; });
  win.loadURL(`file://${path.join(__dirname, 'index.html')}`);
}

function walkFiles(root) {
  const result = [];
  const stack = [root];
  while (stack.length) {
    const current = stack.pop();
    fs.readdirSync(current, { withFileTypes: true }).forEach(entry => {
      if (entry.name.startsWith('.')) return;
      const fullPath = path.join(current, entry.name);
      if (entry.isDirectory()) stack.push(fullPath);
      else if (entry.isFile()) result.push(fullPath);
    });
  }
  return result;
}

function normalizeSlashes(value) {
  return String(value || '').replace(/\\/g, '/').replace(/^\.\//, '');
}

function withoutExtension(value) {
  const ext = path.extname(value);
  return ext ? value.slice(0, -ext.length) : value;
}

function readJson(filePath) {
  try {
    return JSON.parse(fs.readFileSync(filePath, 'utf8'));
  } catch (error) {
    return null;
  }
}

function getBundleRoots(assetsRoot) {
  const roots = new Set();
  fs.readdirSync(assetsRoot, { withFileTypes: true }).forEach(entry => {
    if (!entry.isDirectory()) return;
    const meta = readJson(path.join(assetsRoot, `${entry.name}.meta`));
    if (meta && meta.isBundle) roots.add(entry.name.toLowerCase());
  });
  return roots;
}

function collectMetaUuids(meta) {
  const uuids = [];
  if (meta && meta.uuid) uuids.push(String(meta.uuid).toLowerCase());
  Object.keys(meta && meta.subMetas || {}).forEach(key => {
    const subMeta = meta.subMetas[key];
    if (subMeta && subMeta.uuid) uuids.push(String(subMeta.uuid).toLowerCase());
  });
  return uuids;
}

function makeAssetRecord(filePath, assetsRoot, bundleRoots) {
  const stat = fs.statSync(filePath);
  const relativePath = normalizeSlashes(path.relative(assetsRoot, filePath));
  const meta = readJson(`${filePath}.meta`) || {};
  const parts = relativePath.split('/');
  const bundleRelative = bundleRoots.has(parts[0].toLowerCase()) ? parts.slice(1).join('/') : '';
  return {
    name: path.basename(filePath),
    path: filePath,
    relativePath,
    dbUrl: `db://assets/${relativePath}`,
    extension: path.extname(filePath).toLowerCase() || '(none)',
    size: stat.size,
    uuid: meta.uuid || '',
    uuids: collectMetaUuids(meta),
    width: Number(meta.width) || 0,
    height: Number(meta.height) || 0,
    bundleRelative
  };
}

function addLiteralReference(value, currentFile, assetsRoot, references) {
  let literal = normalizeSlashes(value).trim();
  if (!literal || literal.includes('${') || /^https?:\/\//i.test(literal)) return;
  literal = literal.replace(/[?#].*$/, '');
  const lower = literal.toLowerCase();
  references.literals.add(lower);
  references.literals.add(withoutExtension(lower));

  if (!lower.startsWith('db://assets/') && !literal.includes('/') && !literal.includes('\\') && !path.extname(literal)) return;

  let candidate = '';
  if (lower.startsWith('db://assets/')) {
    candidate = path.join(assetsRoot, literal.slice('db://assets/'.length));
  } else if (!path.isAbsolute(literal) && !literal.includes(':')) {
    candidate = path.resolve(path.dirname(currentFile), literal);
  }
  if (candidate && isInsideOrEqual(assetsRoot, candidate) && fs.existsSync(candidate)) {
    const relative = normalizeSlashes(path.relative(assetsRoot, candidate)).toLowerCase();
    references.paths.add(relative);
    references.paths.add(withoutExtension(relative));
  }
}

function collectTextReferences(content, currentFile, assetsRoot, references) {
  let match;
  UUID_RE.lastIndex = 0;
  while ((match = UUID_RE.exec(content))) references.uuids.add(match[0].toLowerCase());

  // ponytail: exact UUID/quoted-path scan; add a parser only if real projects prove this too noisy.
  QUOTED_RE.lastIndex = 0;
  while ((match = QUOTED_RE.exec(content))) addLiteralReference(match[1], currentFile, assetsRoot, references);
}

function isInsideOrEqual(parent, child) {
  const relative = path.relative(parent, child);
  return !relative || (!relative.startsWith('..') && !path.isAbsolute(relative));
}

function collectProjectReferences(assetFiles, projectPath, assetsRoot) {
  const references = { uuids: new Set(), literals: new Set(), paths: new Set() };
  const extraFiles = [path.join(projectPath, 'project.json')];
  const settingsPath = path.join(projectPath, 'settings');
  if (fs.existsSync(settingsPath)) {
    walkFiles(settingsPath).forEach(filePath => extraFiles.push(filePath));
  }

  assetFiles.concat(extraFiles).forEach(filePath => {
    const ext = path.extname(filePath).toLowerCase();
    if (!TEXT_EXTENSIONS.has(ext) || !fs.existsSync(filePath)) return;
    const stat = fs.statSync(filePath);
    if (stat.size > 8 * 1024 * 1024) return;
    try {
      collectTextReferences(fs.readFileSync(filePath, 'utf8'), filePath, assetsRoot, references);
    } catch (error) {
    }
  });
  return references;
}

function makePathKeys(asset) {
  const keys = [asset.relativePath, asset.dbUrl.replace(/^db:\/\/assets\//i, '')];
  if (asset.bundleRelative) keys.push(asset.bundleRelative);
  return keys.reduce((result, value) => {
    const lower = normalizeSlashes(value).toLowerCase();
    result.push(lower, withoutExtension(lower));
    return result;
  }, []);
}

function isReferenced(asset, references) {
  if (asset.uuids.some(uuid => references.uuids.has(uuid))) return true;
  return makePathKeys(asset).some(key => references.paths.has(key) || references.literals.has(key));
}

function hashFile(filePath) {
  return new Promise((resolve, reject) => {
    const hash = crypto.createHash('sha256');
    const stream = fs.createReadStream(filePath);
    stream.on('data', chunk => hash.update(chunk));
    stream.on('error', reject);
    stream.on('end', () => resolve(hash.digest('hex')));
  });
}

function groupHashedRecords(records) {
  const groups = new Map();
  records.forEach(record => {
    const key = `${record.size}:${record.hash}`;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(record);
  });
  return Array.from(groups.values())
    .filter(group => group.length > 1)
    .map(group => ({
      hash: group[0].hash,
      size: group[0].size,
      count: group.length,
      wasted: group[0].size * (group.length - 1),
      files: group.map(stripPrivateFields)
    }))
    .sort((a, b) => b.wasted - a.wasted);
}

async function findDuplicates(assets) {
  const sizeGroups = new Map();
  assets.forEach(asset => {
    if (!asset.size) return;
    if (!sizeGroups.has(asset.size)) sizeGroups.set(asset.size, []);
    sizeGroups.get(asset.size).push(asset);
  });

  const hashed = [];
  for (const group of sizeGroups.values()) {
    if (group.length < 2) continue;
    for (const asset of group) {
      try {
        hashed.push(Object.assign({}, asset, { hash: await hashFile(asset.path) }));
      } catch (error) {
      }
    }
  }
  return groupHashedRecords(hashed);
}

function stripPrivateFields(asset) {
  return {
    name: asset.name,
    relativePath: asset.relativePath,
    dbUrl: asset.dbUrl,
    extension: asset.extension,
    size: asset.size,
    uuid: asset.uuid,
    width: asset.width,
    height: asset.height
  };
}

async function scanProject(projectPath, thresholdMb) {
  const assetsRoot = path.join(projectPath, 'assets');
  if (!fs.existsSync(assetsRoot) || !fs.statSync(assetsRoot).isDirectory()) {
    throw new Error('项目 assets 目录不存在。');
  }

  const parsedThreshold = Number(thresholdMb);
  const threshold = (Number.isFinite(parsedThreshold) && parsedThreshold >= 0 ? parsedThreshold : 1) * 1024 * 1024;
  const bundleRoots = getBundleRoots(assetsRoot);
  const allFiles = walkFiles(assetsRoot);
  const sourceFiles = allFiles.filter(filePath => path.extname(filePath).toLowerCase() !== '.meta');
  const assets = sourceFiles.map(filePath => makeAssetRecord(filePath, assetsRoot, bundleRoots));
  const references = collectProjectReferences(sourceFiles, projectPath, assetsRoot);

  const large = assets
    .filter(asset => asset.size >= threshold)
    .sort((a, b) => b.size - a.size)
    .map(stripPrivateFields);
  const unused = assets
    .filter(asset => asset.uuid && !UNUSED_EXCLUDED_EXTENSIONS.has(asset.extension) && !isReferenced(asset, references))
    .sort((a, b) => b.size - a.size)
    .map(asset => Object.assign(stripPrivateFields(asset), { reason: '未发现 UUID 或资源路径引用' }));
  const duplicate = await findDuplicates(assets);

  return {
    scannedAt: Date.now(),
    thresholdMb: threshold / 1024 / 1024,
    summary: {
      files: assets.length,
      bytes: assets.reduce((sum, asset) => sum + asset.size, 0),
      duplicateFiles: duplicate.reduce((sum, group) => sum + group.count, 0),
      wastedBytes: duplicate.reduce((sum, group) => sum + group.wasted, 0)
    },
    unused,
    large,
    duplicate
  };
}

function sendResult(sender, payload) {
  if (sender && (!sender.isDestroyed || !sender.isDestroyed())) sender.send(CHANNEL.result, payload);
}

async function onScan(event, payload) {
  try {
    const projectPath = String(Editor.Project.path || '');
    const data = await scanProject(projectPath, payload && payload.thresholdMb);
    sendResult(event.sender, { ok: true, data });
  } catch (error) {
    sendResult(event.sender, { ok: false, error: error && error.message ? error.message : String(error) });
  }
}

function onLocate(event, uuid) {
  const value = String(uuid || '');
  if (!value) return;
  try {
    Editor.Selection.select('asset', value);
    Editor.Ipc.sendToPanel('assets', 'assets:hint', value);
  } catch (error) {
    Editor.warn(`[Resource Audit] Cannot locate asset ${value}: ${error.message || error}`);
  }
}

function selfCheck() {
  const uuid = '11111111-2222-3333-4444-555555555555';
  const references = { uuids: new Set(), literals: new Set(), paths: new Set() };
  collectTextReferences(`{"__uuid__":"${uuid}","path":"GUI/UIMain"}`, 'C:/project/assets/a.json', 'C:/project/assets', references);
  assert(references.uuids.has(uuid));
  assert(references.literals.has('gui/uimain'));
  const groups = groupHashedRecords([
    { name: 'a.png', size: 10, hash: 'same' },
    { name: 'b.png', size: 10, hash: 'same' },
    { name: 'c.png', size: 8, hash: 'other' }
  ]);
  assert.strictEqual(groups.length, 1);
  assert.strictEqual(groups[0].wasted, 10);
  console.log('Resource Audit self-check passed.');
}

module.exports = {
  load() {
    ipcMain = require('electron').ipcMain;
    ipcMain.on(CHANNEL.scan, onScan);
    ipcMain.on(CHANNEL.locate, onLocate);
  },

  unload() {
    if (ipcMain) {
      ipcMain.removeListener(CHANNEL.scan, onScan);
      ipcMain.removeListener(CHANNEL.locate, onLocate);
    }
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

if (require.main === module && process.argv.includes('--self-test')) selfCheck();
