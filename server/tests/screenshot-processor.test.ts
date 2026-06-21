import { describe, it } from 'node:test';
import assert from 'node:assert';
import { computeCropRegion } from '../src/screenshot-processor.js';

describe('computeCropRegion', () => {
  it('expands a small box by 40px', () => {
    const region = computeCropRegion({ x: 100, y: 100, width: 20, height: 20 }, 1000, 1000);
    assert.equal(region.x, 60);
    assert.equal(region.y, 60);
    assert.equal(region.width, 100);
    assert.equal(region.height, 100);
  });

  it('uses 25% buffer for larger elements', () => {
    const region = computeCropRegion({ x: 200, y: 200, width: 400, height: 300 }, 1000, 1000);
    assert.equal(region.x, 100);
    assert.equal(region.y, 125);
    assert.equal(region.width, 600);
    assert.equal(region.height, 450);
  });

  it('clamps to image bounds at top-left', () => {
    const region = computeCropRegion({ x: 10, y: 10, width: 20, height: 20 }, 100, 100);
    assert.equal(region.x, 0);
    assert.equal(region.y, 0);
  });

  it('clamps to image bounds at bottom-right', () => {
    const region = computeCropRegion({ x: 90, y: 90, width: 20, height: 20 }, 100, 100);
    assert.equal(region.x, 50);
    assert.equal(region.y, 50);
    assert.equal(region.width, 50);
    assert.equal(region.height, 50);
  });
});
