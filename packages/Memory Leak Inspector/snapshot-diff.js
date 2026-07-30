'use strict';

const metrics = [
  { key: 'usedJSHeapSize', label: 'JS Heap', bytes: true },
  { key: 'assetTotal', label: 'Cached Assets' },
  { key: 'refPositive', label: 'ref > 0' },
  { key: 'refZero', label: 'ref = 0' },
  { key: 'nodeTotal', label: 'Scene Nodes' },
  { key: 'componentTotal', label: 'Components' }
];

function buildSnapshotDiff(before, after) {
  const beforeSummary = before && before.summary || {};
  const afterSummary = after && after.summary || {};

  return metrics.map(metric => {
    const beforeValue = beforeSummary[metric.key];
    const afterValue = afterSummary[metric.key];
    return {
      key: metric.key,
      label: metric.label,
      bytes: metric.bytes,
      before: typeof beforeValue === 'number' ? beforeValue : null,
      after: typeof afterValue === 'number' ? afterValue : null,
      delta: typeof beforeValue === 'number' && typeof afterValue === 'number' ? afterValue - beforeValue : null
    };
  });
}

module.exports = { buildSnapshotDiff };

if (require.main === module) {
  const assert = require('assert');
  const rows = buildSnapshotDiff(
    { summary: { usedJSHeapSize: 10, assetTotal: 2, refPositive: 1, refZero: 1, nodeTotal: 3, componentTotal: 4 } },
    { summary: { usedJSHeapSize: 15, assetTotal: 3, refPositive: 2, refZero: 1, nodeTotal: 5, componentTotal: 6 } }
  );
  assert.strictEqual(rows[0].delta, 5);
  assert.strictEqual(rows[1].delta, 1);
  assert.strictEqual(rows[3].delta, 0);
  console.log('Memory Leak Inspector snapshot diff self-check passed.');
}
