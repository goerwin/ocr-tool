import assert from 'node:assert/strict';
import { test } from 'node:test';
import { toPixelRect } from './cropFigures.ts';

test('maps a full-page box to the whole image', () => {
	const rect = toPixelRect([0, 0, 1000, 1000], 1000, 1000);
	assert.deepEqual(rect, { left: 0, top: 0, width: 1000, height: 1000 });
});

test('maps a sub-region with padding', () => {
	const rect = toPixelRect([100, 200, 300, 400], 1000, 1000);
	assert.deepEqual(rect, { left: 196, top: 96, width: 208, height: 208 });
});

test('normalizes swapped min/max coordinates', () => {
	const swapped = toPixelRect([300, 400, 100, 200], 1000, 1000);
	const ordered = toPixelRect([100, 200, 300, 400], 1000, 1000);
	assert.deepEqual(swapped, ordered);
});

test('rejects a degenerate (zero-area) box', () => {
	assert.equal(toPixelRect([500, 500, 500, 500], 1000, 1000), null);
});

test('scales to non-square image dimensions', () => {
	// Box touches the origin, so left/top padding clamps to 0; the far edge
	// gains 1% padding (510/1000) of each dimension.
	const rect = toPixelRect([0, 0, 500, 500], 800, 600);
	assert.deepEqual(rect, { left: 0, top: 0, width: 408, height: 306 });
});
