'use strict';

const { ipcRenderer } = require('electron');

const STORAGE_KEY_LANGUAGE = 'cocos_package_obfuscator.language';
const DEFAULT_RESERVED_NAMES = '^messages$\n^Editor$\n^cc$\n^electron$';
const I18N = {
  zh: {
    title: 'Cocos 包混淆器',
    subtitle: '用稳妥默认配置混淆 Cocos Creator 扩展包。它会复制整个目录树，并且只混淆 `.js` 文件。',
    sourceDirLabel: '源目录',
    outputDirLabel: '输出目录',
    pickSourceBtn: '浏览',
    pickOutputBtn: '浏览',
    sourceDirPlaceholder: 'packages/Cocos Realtime Tree',
    outputDirPlaceholder: '留空则自动使用同级 _obfuscated 目录',
    stringArrayLabel: '启用字符串数组',
    controlFlowFlatteningLabel: '启用控制流平坦化',
    selfDefendingLabel: '启用自保护',
    disableConsoleOutputLabel: '禁用控制台输出',
    stringArrayThresholdLabel: '字符串数组阈值 (0-1)',
    controlFlowFlatteningThresholdLabel: '控制流平坦化阈值 (0-1)',
    reservedNamesLabel: '保留名称（逗号或换行分隔的正则）',
    reservedNamesPlaceholder: '^messages$\n^Editor$\n^cc$',
    presetSafeBtn: '安全预设',
    runBtn: '开始混淆',
    statusReady: '就绪。',
    statusRunning: '执行中...',
    statusDone: '完成。已混淆 {obfuscated} 个 JS 文件，复制 {copied} 个文件。',
    statusUnknownError: '未知错误。',
    logSafePreset: '已应用安全预设。代码里仍保持关闭属性名重命名。',
    logStart: '开始混淆:\n{payload}',
    logFailed: '失败: {message}',
    logDone: '完成:\n{result}',
    languageToggle: 'English'
  },
  en: {
    title: 'Cocos Package Obfuscator',
    subtitle: 'Obfuscate a Cocos Creator package with safe defaults. This copies the package tree and only obfuscates `.js` files.',
    sourceDirLabel: 'Source directory',
    outputDirLabel: 'Output directory',
    pickSourceBtn: 'Browse',
    pickOutputBtn: 'Browse',
    sourceDirPlaceholder: 'packages/Cocos Realtime Tree',
    outputDirPlaceholder: 'Leave blank to use _obfuscated sibling',
    stringArrayLabel: 'Enable string array',
    controlFlowFlatteningLabel: 'Control flow flattening',
    selfDefendingLabel: 'Self defending',
    disableConsoleOutputLabel: 'Disable console output',
    stringArrayThresholdLabel: 'String array threshold (0-1)',
    controlFlowFlatteningThresholdLabel: 'Flow flattening threshold (0-1)',
    reservedNamesLabel: 'Reserved names (comma or newline separated regex patterns)',
    reservedNamesPlaceholder: '^messages$\n^Editor$\n^cc$',
    presetSafeBtn: 'Safe preset',
    runBtn: 'Obfuscate',
    statusReady: 'Ready.',
    statusRunning: 'Running...',
    statusDone: 'Done. Obfuscated {obfuscated} JS file(s), copied {copied} file(s).',
    statusUnknownError: 'Unknown error.',
    logSafePreset: 'Applied safe preset. Property renaming stays disabled in code.',
    logStart: 'Start obfuscation:\n{payload}',
    logFailed: 'Failed: {message}',
    logDone: 'Done:\n{result}',
    languageToggle: '中文'
  }
};

const state = {
  language: 'en',
  logs: []
};

const el = {};

document.addEventListener('DOMContentLoaded', init);

function init() {
  bindElements();
  state.language = loadLanguage();
  bindEvents();
  applyLanguage();
  applySafePreset();
  setStatus(t('statusReady'));
}

function bindElements() {
  el.title = document.getElementById('title');
  el.subtitle = document.getElementById('subtitle');
  el.languageToggleBtn = document.getElementById('languageToggleBtn');
  el.sourceDirLabel = document.getElementById('sourceDirLabel');
  el.outputDirLabel = document.getElementById('outputDirLabel');
  el.sourceDir = document.getElementById('sourceDir');
  el.stringArrayLabel = document.getElementById('stringArrayLabel');
  el.controlFlowFlatteningLabel = document.getElementById('controlFlowFlatteningLabel');
  el.selfDefendingLabel = document.getElementById('selfDefendingLabel');
  el.disableConsoleOutputLabel = document.getElementById('disableConsoleOutputLabel');
  el.stringArrayThresholdLabel = document.getElementById('stringArrayThresholdLabel');
  el.controlFlowFlatteningThresholdLabel = document.getElementById('controlFlowFlatteningThresholdLabel');
  el.reservedNamesLabel = document.getElementById('reservedNamesLabel');
  el.outputDir = document.getElementById('outputDir');
  el.pickSourceBtn = document.getElementById('pickSourceBtn');
  el.pickOutputBtn = document.getElementById('pickOutputBtn');
  el.stringArray = document.getElementById('stringArray');
  el.controlFlowFlattening = document.getElementById('controlFlowFlattening');
  el.selfDefending = document.getElementById('selfDefending');
  el.disableConsoleOutput = document.getElementById('disableConsoleOutput');
  el.stringArrayThreshold = document.getElementById('stringArrayThreshold');
  el.controlFlowFlatteningThreshold = document.getElementById('controlFlowFlatteningThreshold');
  el.reservedNames = document.getElementById('reservedNames');
  el.presetSafeBtn = document.getElementById('presetSafeBtn');
  el.runBtn = document.getElementById('runBtn');
  el.status = document.getElementById('status');
  el.log = document.getElementById('log');
}

function bindEvents() {
  el.languageToggleBtn.addEventListener('click', toggleLanguage);

  el.pickSourceBtn.addEventListener('click', () => {
    const selected = ipcRenderer.sendSync('cocos_package_obfuscator:choose-source', el.sourceDir.value);
    if (selected) {
      el.sourceDir.value = selected;
      if (!el.outputDir.value) {
        el.outputDir.value = `${selected}_obfuscated`;
      }
    }
  });

  el.pickOutputBtn.addEventListener('click', () => {
    const selected = ipcRenderer.sendSync('cocos_package_obfuscator:choose-output', el.outputDir.value || el.sourceDir.value);
    if (selected) {
      el.outputDir.value = selected;
    }
  });

  el.presetSafeBtn.addEventListener('click', applySafePreset);
  el.runBtn.addEventListener('click', runObfuscation);
}

function applySafePreset() {
  el.stringArray.checked = true;
  el.controlFlowFlattening.checked = false;
  el.selfDefending.checked = false;
  el.disableConsoleOutput.checked = false;
  el.stringArrayThreshold.value = '0.75';
  el.controlFlowFlatteningThreshold.value = '0.2';
  el.reservedNames.value = DEFAULT_RESERVED_NAMES;
  pushLog(t('logSafePreset'));
}

function collectPayload() {
  return {
    sourceDir: el.sourceDir.value.trim(),
    outputDir: el.outputDir.value.trim(),
    options: {
      stringArray: el.stringArray.checked,
      controlFlowFlattening: el.controlFlowFlattening.checked,
      selfDefending: el.selfDefending.checked,
      disableConsoleOutput: el.disableConsoleOutput.checked,
      stringArrayThreshold: el.stringArrayThreshold.value,
      controlFlowFlatteningThreshold: el.controlFlowFlatteningThreshold.value,
      reservedNames: el.reservedNames.value
    }
  };
}

function runObfuscation() {
  const payload = collectPayload();
  setStatus(t('statusRunning'));
  pushLog(formatText(t('logStart'), {
    payload: JSON.stringify(payload, null, 2)
  }));

  const response = ipcRenderer.sendSync('cocos_package_obfuscator:run', payload);
  if (!response || !response.ok) {
    const message = response && response.error ? response.error : t('statusUnknownError');
    setStatus(message, true);
    pushLog(formatText(t('logFailed'), { message }));
    return;
  }

  const result = response.data;
  setStatus(formatText(t('statusDone'), result.stats));
  pushLog(formatText(t('logDone'), {
    result: JSON.stringify(result, null, 2)
  }));
}

function setStatus(text, isError) {
  el.status.textContent = text;
  el.status.className = isError ? 'status error' : 'status';
}

function pushLog(text) {
  state.logs.push(`[${new Date().toLocaleTimeString()}] ${text}`);
  el.log.textContent = state.logs.join('\n\n');
  el.log.scrollTop = el.log.scrollHeight;
}

function loadLanguage() {
  const saved = window.localStorage.getItem(STORAGE_KEY_LANGUAGE);
  if (saved === 'zh' || saved === 'en') {
    return saved;
  }

  const locale = (navigator.language || '').toLowerCase();
  return locale.indexOf('zh') === 0 ? 'zh' : 'en';
}

function toggleLanguage() {
  state.language = state.language === 'zh' ? 'en' : 'zh';
  window.localStorage.setItem(STORAGE_KEY_LANGUAGE, state.language);
  applyLanguage();
}

function applyLanguage() {
  const language = state.language;
  const pageText = I18N[language];

  document.documentElement.lang = language === 'zh' ? 'zh-CN' : 'en';
  document.title = pageText.title;
  el.title.textContent = pageText.title;
  el.subtitle.textContent = pageText.subtitle;
  el.languageToggleBtn.textContent = pageText.languageToggle;
  el.sourceDirLabel.textContent = pageText.sourceDirLabel;
  el.outputDirLabel.textContent = pageText.outputDirLabel;
  el.sourceDir.placeholder = pageText.sourceDirPlaceholder;
  el.outputDir.placeholder = pageText.outputDirPlaceholder;
  el.pickSourceBtn.textContent = pageText.pickSourceBtn;
  el.pickOutputBtn.textContent = pageText.pickOutputBtn;
  el.stringArrayLabel.textContent = pageText.stringArrayLabel;
  el.controlFlowFlatteningLabel.textContent = pageText.controlFlowFlatteningLabel;
  el.selfDefendingLabel.textContent = pageText.selfDefendingLabel;
  el.disableConsoleOutputLabel.textContent = pageText.disableConsoleOutputLabel;
  el.stringArrayThresholdLabel.textContent = pageText.stringArrayThresholdLabel;
  el.controlFlowFlatteningThresholdLabel.textContent = pageText.controlFlowFlatteningThresholdLabel;
  el.reservedNamesLabel.textContent = pageText.reservedNamesLabel;
  el.reservedNames.placeholder = pageText.reservedNamesPlaceholder;
  el.presetSafeBtn.textContent = pageText.presetSafeBtn;
  el.runBtn.textContent = pageText.runBtn;
}

function t(key) {
  return I18N[state.language][key];
}

function formatText(template, values) {
  return String(template).replace(/\{(\w+)\}/g, (_, key) => {
    return values && values[key] !== undefined ? String(values[key]) : '';
  });
}
