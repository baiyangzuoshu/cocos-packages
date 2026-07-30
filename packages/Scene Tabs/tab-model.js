'use strict';

const assert = require('assert');
const path = require('path');

function typeFromUrl(url) {
  const ext = path.extname(String(url || '')).toLowerCase();
  if (ext === '.fire') return 'scene';
  if (ext === '.prefab') return 'prefab';
  return '';
}

function makeTab(uuid, url) {
  const type = typeFromUrl(url);
  if (!uuid || !type) return null;
  return {
    uuid: String(uuid),
    url: String(url),
    name: path.basename(url, path.extname(url)),
    type
  };
}

function addTab(tabs, tab) {
  if (!tab) return tabs.slice();
  const index = tabs.findIndex(item => item.uuid === tab.uuid);
  if (index < 0) return [tab].concat(tabs);
  return tabs.map((item, itemIndex) => itemIndex === index ? tab : item);
}

function removeTab(tabs, uuid) {
  return tabs.filter(item => item.uuid !== uuid);
}

function normalizeTabs(tabs, resolveUrl) {
  return (Array.isArray(tabs) ? tabs : []).reduce((result, item) => {
    const url = item && item.uuid && resolveUrl(item.uuid);
    const tab = makeTab(item && item.uuid, url);
    if (tab && !result.some(saved => saved.uuid === tab.uuid)) result.push(tab);
    return result;
  }, []);
}

module.exports = { addTab, makeTab, normalizeTabs, removeTab, typeFromUrl };

if (require.main === module && process.argv.includes('--self-test')) {
  const scene = makeTab('scene-uuid', 'db://assets/scenes/Main.fire');
  const prefab = makeTab('prefab-uuid', 'db://assets/gui/UIMain.prefab');
  assert.deepStrictEqual([scene.type, scene.name], ['scene', 'Main']);
  assert.deepStrictEqual([prefab.type, prefab.name], ['prefab', 'UIMain']);
  assert.deepStrictEqual(addTab([scene], prefab), [prefab, scene]);
  assert.deepStrictEqual(addTab([scene, prefab], scene), [scene, prefab]);
  assert.deepStrictEqual(removeTab([scene, prefab], 'scene-uuid'), [prefab]);
  assert.deepStrictEqual(normalizeTabs([scene, prefab], uuid => (
    uuid === 'prefab-uuid' ? prefab.url : ''
  )), [prefab]);
  console.log('Scene Tabs self-check passed.');
}
