;(function () {
  'use strict';

  var VERSION = '0.1.0';
  var idSeed = 1;
  var idKey = '__CocosRealtimeTreeId__';
  var overlayId = '__cocos_realtime_tree_overlay__';

  function safeString(value) {
    return value === undefined || value === null ? '' : String(value);
  }

  function getNodeId(node) {
    if (!node[idKey]) {
      node[idKey] = 'n' + idSeed++;
    }
    return node[idKey];
  }

  function getClassName(cc, target) {
    if (!target) {
      return '';
    }

    try {
      if (cc && cc.js && typeof cc.js.getClassName === 'function') {
        return cc.js.getClassName(target) || '';
      }
    } catch (error) {
    }

    return target.__classname__ || target._classname || target.name || (target.constructor && target.constructor.name) || '';
  }

  function readComponents(cc, node) {
    var comps = node._components || [];
    var result = [];

    for (var i = 0; i < comps.length; i++) {
      var comp = comps[i];
      if (comp) {
        result.push(getClassName(cc, comp));
      }
    }

    return result;
  }

  function round(value) {
    return Math.round((Number(value) || 0) * 100) / 100;
  }

  function isSceneNode(cc, node) {
    return !!(cc && cc.Scene && node instanceof cc.Scene);
  }

  function readActiveState(cc, node) {
    if (isSceneNode(cc, node)) {
      return {
        active: true,
        activeInHierarchy: true
      };
    }

    return {
      active: !!node.active,
      activeInHierarchy: !!node.activeInHierarchy
    };
  }

  function readNode(cc, node, depth, maxDepth) {
    var children = node.children || [];
    var activeState = readActiveState(cc, node);
    var item = {
      id: getNodeId(node),
      name: safeString(node.name || ''),
      active: activeState.active,
      activeInHierarchy: activeState.activeInHierarchy,
      x: round(node.x),
      y: round(node.y),
      width: round(node.width),
      height: round(node.height),
      scaleX: round(node.scaleX),
      scaleY: round(node.scaleY),
      opacity: typeof node.opacity === 'number' ? node.opacity : 255,
      zIndex: typeof node.zIndex === 'number' ? node.zIndex : 0,
      childCount: children.length,
      components: readComponents(cc, node),
      children: []
    };

    if (depth < maxDepth) {
      for (var i = 0; i < children.length; i++) {
        item.children.push(readNode(cc, children[i], depth + 1, maxDepth));
      }
    }

    return item;
  }

  function walk(node, visitor) {
    if (!node) {
      return null;
    }
    if (visitor(node)) {
      return node;
    }

    var children = node.children || [];
    for (var i = 0; i < children.length; i++) {
      var found = walk(children[i], visitor);
      if (found) {
        return found;
      }
    }
    return null;
  }

  function findNodeById(id) {
    var cc = window.cc;
    var scene = cc && cc.director && cc.director.getScene && cc.director.getScene();
    return walk(scene, function (node) {
      return node && node[idKey] === id;
    });
  }

  function capture(options) {
    var cc = window.cc;
    if (!cc || !cc.director || !cc.director.getScene) {
      return {
        ok: false,
        version: VERSION,
        error: 'window.cc.director.getScene is not available. Open a running Cocos Creator web preview/build first.'
      };
    }

    var scene = cc.director.getScene();
    if (!scene) {
      return {
        ok: false,
        version: VERSION,
        error: 'No active scene.'
      };
    }

    options = options || {};
    var maxDepth = typeof options.maxDepth === 'number' ? options.maxDepth : 64;
    var root = readNode(cc, scene, 0, maxDepth);

    return {
      ok: true,
      version: VERSION,
      href: safeString(window.location && window.location.href || ''),
      engineVersion: safeString(cc.ENGINE_VERSION || cc.ENGINE_VERSION_STRING || ''),
      timestamp: Date.now(),
      isoTime: new Date().toISOString(),
      tree: root,
      summary: summarize(root)
    };
  }

  function summarize(root) {
    var total = 0;
    var active = 0;
    var inactive = 0;
    var components = {};

    function visit(item) {
      total += 1;
      if (item.activeInHierarchy) {
        active += 1;
      } else {
        inactive += 1;
      }
      item.components.forEach(function (name) {
        components[name] = (components[name] || 0) + 1;
      });
      item.children.forEach(visit);
    }

    visit(root);
    return {
      total: total,
      active: active,
      inactive: inactive,
      components: components
    };
  }

  function detail(id) {
    var cc = window.cc;
    var node = findNodeById(id);
    if (!node) {
      return {
        ok: false,
        error: 'Node is not available.'
      };
    }

    var comps = node._components || [];
    var activeState = readActiveState(cc, node);
    return {
      ok: true,
      id: id,
      name: safeString(node.name || ''),
      canToggleActive: !isSceneNode(cc, node),
      canEditScale: !isSceneNode(cc, node),
      active: activeState.active,
      activeInHierarchy: activeState.activeInHierarchy,
      position: { x: round(node.x), y: round(node.y) },
      size: { width: round(node.width), height: round(node.height) },
      anchor: { x: round(node.anchorX), y: round(node.anchorY) },
      scale: { x: round(node.scaleX), y: round(node.scaleY) },
      rotation: round(node.angle !== undefined ? node.angle : node.rotation),
      opacity: typeof node.opacity === 'number' ? node.opacity : 255,
      zIndex: typeof node.zIndex === 'number' ? node.zIndex : 0,
      color: node.color ? safeString(node.color.toHEX ? node.color.toHEX('#rrggbb') : node.color) : '',
      components: readComponents(cc, node),
      componentCount: comps.length,
      childCount: (node.children || []).length
    };
  }

  function setActive(id, active) {
    var cc = window.cc;
    var node = findNodeById(id);
    if (!node) {
      return {
        ok: false,
        error: 'Node is not available.'
      };
    }

    if (isSceneNode(cc, node)) {
      return {
        ok: false,
        error: 'Scene root does not support active toggle.'
      };
    }

    node.active = !!active;
    return detail(id);
  }

  function setScale(id, scaleX, scaleY) {
    var cc = window.cc;
    var node = findNodeById(id);
    if (!node) {
      return {
        ok: false,
        error: 'Node is not available.'
      };
    }

    if (isSceneNode(cc, node)) {
      return {
        ok: false,
        error: 'Scene root does not support scale edit.'
      };
    }

    scaleX = Number(scaleX);
    scaleY = Number(scaleY);
    if (!isFinite(scaleX) || !isFinite(scaleY)) {
      return {
        ok: false,
        error: 'Scale must be a valid number.'
      };
    }

    node.scaleX = scaleX;
    node.scaleY = scaleY;
    return detail(id);
  }

  function flash(id) {
    var node = findNodeById(id);
    var cc = window.cc;
    if (!node || !cc) {
      return false;
    }

    var canvas = document.getElementById('GameCanvas') || document.querySelector('canvas');
    if (!canvas || !node.convertToWorldSpaceAR) {
      return false;
    }

    var world = node.convertToWorldSpaceAR(cc.v2 ? cc.v2(0, 0) : { x: 0, y: 0 });
    var rect = canvas.getBoundingClientRect();
    var designSize = cc.view && cc.view.getDesignResolutionSize ? cc.view.getDesignResolutionSize() : { width: canvas.width, height: canvas.height };
    var sx = rect.width / (designSize.width || canvas.width || rect.width || 1);
    var sy = rect.height / (designSize.height || canvas.height || rect.height || 1);
    var width = Math.max(8, Math.abs((node.width || 0) * (node.scaleX || 1) * sx));
    var height = Math.max(8, Math.abs((node.height || 0) * (node.scaleY || 1) * sy));
    var left = rect.left + world.x * sx - width * (node.anchorX || 0.5);
    var top = rect.top + rect.height - world.y * sy - height * (1 - (node.anchorY || 0.5));
    var overlay = document.getElementById(overlayId);

    if (!overlay) {
      overlay = document.createElement('div');
      overlay.id = overlayId;
      overlay.style.position = 'fixed';
      overlay.style.pointerEvents = 'none';
      overlay.style.zIndex = '2147483647';
      overlay.style.border = '2px solid #ffcf5a';
      overlay.style.background = 'rgba(255, 207, 90, 0.14)';
      overlay.style.boxShadow = '0 0 16px rgba(255, 207, 90, 0.75)';
      document.body.appendChild(overlay);
    }

    overlay.style.left = left + 'px';
    overlay.style.top = top + 'px';
    overlay.style.width = width + 'px';
    overlay.style.height = height + 'px';
    overlay.style.display = 'block';

    clearTimeout(overlay.__hideTimer);
    overlay.__hideTimer = setTimeout(function () {
      overlay.style.display = 'none';
    }, 900);

    return true;
  }

  window.__CocosRealtimeTreeProbe = {
    version: VERSION,
    capture: capture,
    detail: detail,
    setActive: setActive,
    setScale: setScale,
    flash: flash
  };
})();
