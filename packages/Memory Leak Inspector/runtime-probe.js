;(function () {
  'use strict';

  function install(root) {
    function eachCache(cache, iterator) {
      if (!cache) {
        return;
      }
      if (typeof cache.forEach === 'function') {
        cache.forEach(iterator);
        return;
      }
      var map = cache._map || cache.map || cache._entries || cache;
      Object.keys(map || {}).forEach(function (key) {
        iterator(map[key], key);
      });
    }

    function getRefCount(asset) {
      if (!asset) {
        return null;
      }
      if (typeof asset.refCount === 'number') {
        return asset.refCount;
      }
      if (typeof asset._ref === 'number') {
        return asset._ref;
      }
      return typeof asset._refCount === 'number' ? asset._refCount : null;
    }

    function getSceneSummary(cc) {
      var scene = cc.director && cc.director.getScene && cc.director.getScene();
      var result = { nodeTotal: 0, componentTotal: 0 };

      function visit(node) {
        if (!node) {
          return;
        }
        result.nodeTotal += 1;
        result.componentTotal += (node._components || []).length;
        (node.children || []).forEach(visit);
      }

      visit(scene);
      return result;
    }

    function capture() {
      var cc = root.cc;
      var memory = root.performance && root.performance.memory;
      if (!cc || !cc.assetManager || !cc.assetManager.assets) {
        return { ok: false, error: 'Cocos AssetManager is not ready.' };
      }

      var summary = {
        usedJSHeapSize: memory && typeof memory.usedJSHeapSize === 'number' ? memory.usedJSHeapSize : null,
        assetTotal: 0,
        refPositive: 0,
        refZero: 0,
        refUnknown: 0,
        nodeTotal: 0,
        componentTotal: 0
      };

      eachCache(cc.assetManager.assets, function (asset) {
        var refCount = getRefCount(asset);
        summary.assetTotal += 1;
        if (refCount === 0) {
          summary.refZero += 1;
        } else if (typeof refCount === 'number') {
          summary.refPositive += 1;
        } else {
          summary.refUnknown += 1;
        }
      });

      var scene = getSceneSummary(cc);
      summary.nodeTotal = scene.nodeTotal;
      summary.componentTotal = scene.componentTotal;
      return { ok: true, timestamp: Date.now(), summary: summary };
    }

    var api = { capture: capture };
    root.__MemoryLeakInspectorProbe = api;
    return api;
  }

  var root = typeof window !== 'undefined' ? window : globalThis;
  var api = install(root);

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = { install: install };
    if (typeof process !== 'undefined' && process.argv.indexOf('--self-check') !== -1) {
      var assert = require('assert');
      var fakeRoot = {
        performance: { memory: { usedJSHeapSize: 1048576 } },
        cc: {
          assetManager: { assets: new Map([['a', { refCount: 1 }], ['b', { refCount: 0 }]]) },
          director: { getScene: function () { return { _components: [{}], children: [{ _components: [], children: [] }] }; } }
        }
      };
      var snapshot = install(fakeRoot).capture();
      snapshot = JSON.parse(JSON.stringify(snapshot));
      assert.strictEqual(snapshot.summary.assetTotal, 2);
      assert.strictEqual(snapshot.summary.refPositive, 1);
      assert.strictEqual(snapshot.summary.refZero, 1);
      assert.strictEqual(snapshot.summary.nodeTotal, 2);
      console.log('Memory Leak Inspector runtime probe self-check passed.');
    }
  }
})();
