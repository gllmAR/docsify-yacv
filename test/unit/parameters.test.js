import test from 'node:test';
import assert from 'node:assert/strict';
import {
  defaultValues,
  normalizeValues,
  parseParameters,
  withParameters,
  standalonePartPy,
} from '../../src/parameters.js';

const SOURCE = `"""A study."""\nPARAMETERS = [
  {"name":"tiles","label":"2 ft divisions","type":"int","min":4,"max":20,"step":1,"default":11},
  {"name":"clearance","label":"Speaker clearance","type":"float","min":0.2,"max":1.2,"step":0.05,"default":0.6,"unit":"m"}
]\n\nfrom __future__ import annotations\nTILES = globals().get("_B3D_LIVE_PARAMS", {}).get("tiles", 11)\n`;

test('parses and validates parameter metadata', () => {
  const specs = parseParameters(SOURCE);
  assert.equal(specs.length, 2);
  assert.deepEqual(specs[0], {
    name: 'tiles', label: '2 ft divisions', type: 'int',
    min: 4, max: 20, step: 1, default: 11,
  });
  assert.equal(specs[1].unit, 'm');
  assert.deepEqual(defaultValues(specs), { tiles: 11, clearance: 0.6 });
  assert.deepEqual(normalizeValues(specs, { tiles: 23.7, clearance: -1 }),
    { tiles: 20, clearance: 0.2 });
});

test('injects values after future imports and preserves the docstring', () => {
  const out = withParameters(SOURCE, { tiles: 13, clearance: 0.75 });
  assert.match(out, /_B3D_LIVE_PARAMS = \{"tiles":13,"clearance":0.75\}/);
  assert.ok(out.indexOf('from __future__') < out.indexOf('_B3D_LIVE_PARAMS'));
  assert.ok(out.indexOf('"""A study."""') < out.indexOf('_B3D_LIVE_PARAMS'));
});

test('malformed parameter blocks are ignored', () => {
  assert.deepEqual(parseParameters('PARAMETERS = [{oops}]'), []);
  assert.equal(withParameters('x = 1\n', {}), 'x = 1\n');
});

test('standalone export bakes values and a dependency header', () => {
  const out = standalonePartPy(SOURCE, { tiles: 9, clearance: 0.4 }, 'test deps');
  assert.match(out, /^# Self-contained docsify-yacv variation/);
  assert.match(out, /Runtime dependencies: test deps/);
  assert.match(out, /_B3D_LIVE_PARAMS = \{"tiles":9,"clearance":0.4\}/);
  assert.ok(out.includes('"""A study."""'));
});
