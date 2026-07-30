;(function () {
  'use strict';

  var VERSION = '0.1.0';

  function safeString(value) {
    if (value === undefined || value === null) {
      return '';
    }
    return String(value);
  }

  function eachCache(cache, iterator) {
    if (!cache) {
      return;
    }

    if (typeof cache.forEach === 'function') {
      try {
        cache.forEach(function (value, key) {
          iterator(value, key);
        });
        return;
      } catch (error) {
      }
    }

    var map = cache._map || cache.map || cache._entries;
    if (map && typeof map === 'object') {
      Object.keys(map).forEach(function (key) {
        iterator(map[key], key);
      });
      return;
    }

    if (typeof cache === 'object') {
      Object.keys(cache).forEach(function (key) {
        var value = cache[key];
        if (value && typeof value === 'object') {
          iterator(value, key);
        }
      });
    }
  }

  function getClassName(cc, asset) {
    if (!asset) {
      return 'Unknown';
    }

    try {
      if (cc && cc.js && typeof cc.js.getClassName === 'function') {
        var className = cc.js.getClassName(asset);
        if (className) {
          return className;
        }
      }
    } catch (error) {
    }

    return asset.__classname__ ||
      asset._classname ||
      (asset.constructor && asset.constructor.name) ||
      'Unknown';
  }

  function getCategory(typeName) {
    var name = safeString(typeName).toLowerCase();

    if (name.indexOf('prefab') !== -1) {
      return 'Prefab';
    }
    if (name.indexOf('json') !== -1) {
      return 'Json';
    }
    if (
      name.indexOf('spriteframe') !== -1 ||
      name.indexOf('texture') !== -1 ||
      name.indexOf('spriteatlas') !== -1 ||
      name.indexOf('imageasset') !== -1
    ) {
      return 'Image';
    }
    if (name.indexOf('audio') !== -1) {
      return 'Audio';
    }
    if (name.indexOf('scene') !== -1) {
      return 'Scene';
    }
    if (name.indexOf('material') !== -1 || name.indexOf('effect') !== -1) {
      return 'Material';
    }
    if (name.indexOf('font') !== -1 || name.indexOf('ttf') !== -1) {
      return 'Font';
    }
    if (name.indexOf('animation') !== -1 || name.indexOf('skeleton') !== -1) {
      return 'Animation';
    }

    return 'Other';
  }

  function isPrefabType(typeName) {
    return safeString(typeName).toLowerCase().indexOf('prefab') !== -1;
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
    if (typeof asset._refCount === 'number') {
      return asset._refCount;
    }
    return null;
  }

  function getUuid(asset, fallback) {
    return safeString(
      asset && (asset._uuid || asset.uuid || asset.__uuid__ || asset._nativeAsset) ||
      fallback ||
      ''
    );
  }

  function normalizeUuid(cc, uuid) {
    uuid = safeString(uuid);
    if (!uuid) {
      return '';
    }

    try {
      if (cc && cc.assetManager && cc.assetManager.utils && typeof cc.assetManager.utils.decodeUuid === 'function') {
        return cc.assetManager.utils.decodeUuid(uuid);
      }
    } catch (error) {
    }

    return uuid;
  }

  function pushMeta(index, cc, bundleName, uuid, assetPath, type) {
    uuid = safeString(uuid);
    if (!uuid) {
      return;
    }

    var info = {
      bundle: safeString(bundleName),
      path: safeString(assetPath),
      type: safeString(type)
    };

    index[uuid] = info;

    var decoded = normalizeUuid(cc, uuid);
    if (decoded && decoded !== uuid) {
      index[decoded] = info;
    }
  }

  function readUuidFromValue(value) {
    if (!value) {
      return '';
    }

    if (typeof value === 'string') {
      return value;
    }

    if (Array.isArray(value)) {
      for (var i = 0; i < value.length; i++) {
        if (typeof value[i] === 'string' && value[i].length >= 16) {
          return value[i];
        }
      }
      return '';
    }

    return value.uuid || value._uuid || value.rawUuid || value.redirect || '';
  }

  function indexBundleConfig(index, cc, bundle, bundleName) {
    if (!bundle) {
      return;
    }

    var config = bundle._config || bundle.config;
    if (!config) {
      return;
    }

    eachCache(config.assetInfos, function (info, key) {
      if (!info) {
        return;
      }
      var uuid = readUuidFromValue(info);
      var assetPath = info.path || info.url || key;
      var type = info.ctor && (info.ctor.__classname__ || info.ctor.name) || info.type || '';
      pushMeta(index, cc, bundleName, uuid, assetPath, type);
    });

    eachCache(config.paths, function (info, key) {
      var uuid = readUuidFromValue(info);
      var type = '';
      if (info && typeof info === 'object' && !Array.isArray(info)) {
        type = info.type || info.ctor || '';
      } else if (Array.isArray(info) && info.length > 1) {
        type = info[1];
      }
      pushMeta(index, cc, bundleName, uuid, key, type);
    });
  }

  function collectBundleIndex(cc) {
    var result = {
      bundles: [],
      index: {}
    };

    var bundles = cc && cc.assetManager && cc.assetManager.bundles;
    eachCache(bundles, function (bundle, key) {
      if (!bundle) {
        return;
      }
      var name = safeString(bundle.name || key || '');
      result.bundles.push(name);
      indexBundleConfig(result.index, cc, bundle, name);
    });

    return result;
  }

  function getSize(asset) {
    var width = 0;
    var height = 0;

    if (!asset) {
      return { width: width, height: height };
    }

    if (typeof asset.width === 'number') {
      width = asset.width;
    }
    if (typeof asset.height === 'number') {
      height = asset.height;
    }

    try {
      if ((!width || !height) && typeof asset.getRect === 'function') {
        var rect = asset.getRect();
        if (rect) {
          width = width || rect.width || 0;
          height = height || rect.height || 0;
        }
      }
    } catch (error) {
    }

    if ((!width || !height) && asset._rect) {
      width = width || asset._rect.width || 0;
      height = height || asset._rect.height || 0;
    }

    if ((!width || !height) && asset._texture) {
      width = width || asset._texture.width || 0;
      height = height || asset._texture.height || 0;
    }

    return { width: width || 0, height: height || 0 };
  }

  function estimateMemoryBytes(asset, type, category, size) {
    var typeName = safeString(type).toLowerCase();
    var width = size && size.width || 0;
    var height = size && size.height || 0;
    var data = null;

    if (typeName.indexOf('texture') !== -1 || typeName.indexOf('imageasset') !== -1) {
      return width > 0 && height > 0 ? width * height * 4 : null;
    }

    if (category === 'Json') {
      data = asset && (asset.json || asset._nativeAsset || asset._file || asset.text || asset._text || null);
      try {
        return data !== null && data !== undefined ? JSON.stringify(data).length * 2 : null;
      } catch (error) {
        return null;
      }
    }

    if (typeName.indexOf('textasset') !== -1 || typeName.indexOf('text') !== -1) {
      data = safeString(asset && (asset.text || asset._text || asset._nativeAsset || ''));
      return data ? data.length * 2 : null;
    }

    return null;
  }

  function getRuntimeMemory() {
    var memory = window.performance && window.performance.memory;

    if (!memory) {
      return {
        available: false
      };
    }

    return {
      available: true,
      usedJSHeapSize: typeof memory.usedJSHeapSize === 'number' ? memory.usedJSHeapSize : null,
      totalJSHeapSize: typeof memory.totalJSHeapSize === 'number' ? memory.totalJSHeapSize : null,
      jsHeapSizeLimit: typeof memory.jsHeapSizeLimit === 'number' ? memory.jsHeapSizeLimit : null
    };
  }

  function getDependUtil(cc) {
    return cc && cc.assetManager && cc.assetManager.dependUtil || null;
  }

  function getDependencyUuids(cc, uuid) {
    var dependUtil = getDependUtil(cc);
    var result = [];
    var record = null;

    if (!dependUtil || !uuid) {
      return result;
    }

    try {
      if (typeof dependUtil.getDepsRecursively === 'function') {
        result = dependUtil.getDepsRecursively(uuid) || [];
      } else if (typeof dependUtil.getDeps === 'function') {
        result = dependUtil.getDeps(uuid) || [];
      } else if (dependUtil._depends) {
        record = dependUtil._depends[uuid] || dependUtil._depends[normalizeUuid(cc, uuid)];
        result = record && record.deps || [];
      }
    } catch (error) {
      result = [];
    }

    return Array.isArray(result) ? result : [];
  }

  function getPrefabRefInfo(asset) {
    return {
      uuid: getUuid(asset, ''),
      name: safeString(asset && asset.name || ''),
      path: safeString(asset && asset.path || ''),
      displayName: safeString(asset && (asset.path || asset.name || asset.uuid) || '')
    };
  }

  function buildLoadedPrefabImageReferenceIndex(cc, assets) {
    var prefabRefs = {};
    var imageAssetMap = {};

    assets.forEach(function (asset) {
      if (asset && asset.category === 'Image') {
        imageAssetMap[asset.uuid] = asset;
        imageAssetMap[normalizeUuid(cc, asset.uuid)] = asset;
      }
    });

    assets.forEach(function (asset) {
      var prefabInfo;
      var prefabUuid;

      if (!asset || asset.category !== 'Prefab') {
        return;
      }

      prefabInfo = getPrefabRefInfo(asset);
      prefabUuid = normalizeUuid(cc, prefabInfo.uuid) || prefabInfo.uuid;
      getDependencyUuids(cc, prefabUuid).forEach(function (depUuid) {
        var normalizedDep = normalizeUuid(cc, depUuid);
        var imageAsset = imageAssetMap[depUuid] || imageAssetMap[normalizedDep];
        var targetUuid = imageAsset && imageAsset.uuid;

        if (!targetUuid) {
          return;
        }
        if (!prefabRefs[targetUuid]) {
          prefabRefs[targetUuid] = [];
        }
        if (!prefabRefs[targetUuid].some(function (item) { return item.uuid === prefabInfo.uuid; })) {
          prefabRefs[targetUuid].push(prefabInfo);
        }
      });
    });

    return prefabRefs;
  }

  function collectPrefabMetaList(metaIndex) {
    var seen = {};
    var prefabs = [];

    Object.keys(metaIndex || {}).forEach(function (key) {
      var info = metaIndex[key];
      var uuid = info && info.uuid;

      if (!info || !uuid || seen[uuid] || !isPrefabType(info.type)) {
        return;
      }

      seen[uuid] = true;
      prefabs.push({
        uuid: uuid,
        path: safeString(info.path || ''),
        name: safeString(info.path || uuid),
        displayName: safeString(info.path || uuid)
      });
    });

    return prefabs;
  }

  function buildAllPrefabImageReferenceIndex(cc, assets, metaIndex) {
    var prefabRefs = {};
    var imageAssetMap = {};

    assets.forEach(function (asset) {
      if (asset && asset.category === 'Image') {
        imageAssetMap[asset.uuid] = asset;
        imageAssetMap[normalizeUuid(cc, asset.uuid)] = asset;
      }
    });

    collectPrefabMetaList(metaIndex).forEach(function (prefabInfo) {
      var prefabUuid = normalizeUuid(cc, prefabInfo.uuid) || prefabInfo.uuid;

      getDependencyUuids(cc, prefabUuid).forEach(function (depUuid) {
        var normalizedDep = normalizeUuid(cc, depUuid);
        var imageAsset = imageAssetMap[depUuid] || imageAssetMap[normalizedDep];
        var targetUuid = imageAsset && imageAsset.uuid;

        if (!targetUuid) {
          return;
        }
        if (!prefabRefs[targetUuid]) {
          prefabRefs[targetUuid] = [];
        }
        if (!prefabRefs[targetUuid].some(function (item) { return item.uuid === prefabInfo.uuid; })) {
          prefabRefs[targetUuid].push(prefabInfo);
        }
      });
    });

    return prefabRefs;
  }

  function applyPrefabImageReferences(cc, assets, metaIndex) {
    var prefabRefs = buildLoadedPrefabImageReferenceIndex(cc, assets);
    var allPrefabRefs = buildAllPrefabImageReferenceIndex(cc, assets, metaIndex);
    var loadedPrefabUuids = {};

    assets.forEach(function (asset) {
      if (asset && asset.category === 'Prefab') {
        loadedPrefabUuids[asset.uuid] = true;
        loadedPrefabUuids[normalizeUuid(cc, asset.uuid)] = true;
      }
    });

    assets.forEach(function (asset) {
      var refs = prefabRefs[asset.uuid] || [];
      var allRefs = allPrefabRefs[asset.uuid] || [];
      var missingRefs = allRefs.filter(function (item) {
        return !loadedPrefabUuids[item.uuid] && !loadedPrefabUuids[normalizeUuid(cc, item.uuid)];
      });

      asset.prefabRefs = refs;
      asset.prefabRefCount = refs.length;
      asset.prefabRefsText = refs.map(function (item) {
        return item.displayName;
      }).join(', ');
      asset.missingPrefabRefs = missingRefs;
      asset.missingPrefabRefCount = missingRefs.length;
      asset.missingPrefabRefsText = missingRefs.map(function (item) {
        return item.displayName;
      }).join(', ');
    });
  }

  function readAsset(cc, asset, key, metaIndex) {
    var uuid = getUuid(asset, key);
    var meta = metaIndex[uuid] || metaIndex[normalizeUuid(cc, uuid)] || {};
    var type = getClassName(cc, asset);
    var size = getSize(asset);
    var category = getCategory(type);
    var nativeUrl = safeString(asset && (asset.nativeUrl || asset._nativeUrl || asset._native || ''));
    var path = safeString(meta.path || asset && (asset._url || asset.url || '') || '');

    return {
      key: safeString(key || uuid),
      uuid: uuid,
      name: safeString(asset && asset.name || ''),
      type: type,
      category: category,
      refCount: getRefCount(asset),
      bundle: safeString(meta.bundle || ''),
      path: path,
      nativeUrl: nativeUrl,
      width: size.width,
      height: size.height,
      memoryBytes: estimateMemoryBytes(asset, type, category, size),
      prefabRefs: [],
      prefabRefCount: 0,
      prefabRefsText: '',
      missingPrefabRefs: [],
      missingPrefabRefCount: 0,
      missingPrefabRefsText: '',
      loaded: true
    };
  }

  function summarize(cc, assets, bundleNames, runtimeMemory) {
    var summary = {
      total: assets.length,
      refPositive: 0,
      refZero: 0,
      refUnknown: 0,
      estimatedMemoryBytes: 0,
      estimatedMemoryCount: 0,
      byCategory: {},
      byType: {},
      byBundle: {},
      bundles: bundleNames.slice(),
      runtimeMemory: runtimeMemory,
      dynamicAtlas: getDynamicAtlasSummary(cc)
    };

    assets.forEach(function (asset) {
      if (asset.refCount === 0) {
        summary.refZero += 1;
      } else if (typeof asset.refCount === 'number') {
        summary.refPositive += 1;
      } else {
        summary.refUnknown += 1;
      }

      summary.byCategory[asset.category] = (summary.byCategory[asset.category] || 0) + 1;
      summary.byType[asset.type] = (summary.byType[asset.type] || 0) + 1;

      var bundle = asset.bundle || '(unknown)';
      summary.byBundle[bundle] = (summary.byBundle[bundle] || 0) + 1;

      if (typeof asset.memoryBytes === 'number') {
        summary.estimatedMemoryBytes += asset.memoryBytes;
        summary.estimatedMemoryCount += 1;
      }
    });

    return summary;
  }

  function getDynamicAtlasSummary(cc) {
    var manager = cc && cc.dynamicAtlasManager;
    if (!manager) {
      return {
        available: false
      };
    }

    var atlases = manager._atlases || manager.atlases || [];
    return {
      available: true,
      enabled: !!manager.enabled,
      atlasCount: atlases.length || 0
    };
  }

  function capture() {
    var cc = window.cc;
    if (!cc || !cc.assetManager || !cc.assetManager.assets) {
      return {
        ok: false,
        version: VERSION,
        error: 'window.cc.assetManager.assets is not available. Open a running Cocos Creator web preview/build first.'
      };
    }

    var bundleInfo = collectBundleIndex(cc);
    var assets = [];
    var runtimeMemory = getRuntimeMemory();

    eachCache(cc.assetManager.assets, function (asset, key) {
      if (!asset) {
        return;
      }
      assets.push(readAsset(cc, asset, key, bundleInfo.index));
    });

    applyPrefabImageReferences(cc, assets, bundleInfo.index);

    assets.sort(function (a, b) {
      var left = [a.category, a.type, a.bundle, a.path, a.name, a.uuid].join('|');
      var right = [b.category, b.type, b.bundle, b.path, b.name, b.uuid].join('|');
      return left < right ? -1 : left > right ? 1 : 0;
    });

    return {
      ok: true,
      version: VERSION,
      href: safeString(window.location && window.location.href || ''),
      engineVersion: safeString(cc.ENGINE_VERSION || cc.ENGINE_VERSION_STRING || ''),
      timestamp: Date.now(),
      isoTime: new Date().toISOString(),
      summary: summarize(cc, assets, bundleInfo.bundles, runtimeMemory),
      assets: assets
    };
  }

  window.__ResourceProfilerProbe = {
    version: VERSION,
    capture: capture
  };
})();
