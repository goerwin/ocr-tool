import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { ManifestPage } from './manifest.ts';
import {
	assignBatchKeys,
	mergePages,
	type NewPage,
	sortPages,
} from './pageOrder.ts';

test('assignBatchKeys keys numbered pages and anchors unnumbered ones', () => {
	// page 42, a blank/figure page, then 43, then two front-matter-style nulls.
	const keys = assignBatchKeys([42, null, 43, null, null]);
	assert.deepEqual(keys, [
		{ keyPrimary: 42, keySub: 0 },
		{ keyPrimary: 42, keySub: 1 },
		{ keyPrimary: 43, keySub: 0 },
		{ keyPrimary: 43, keySub: 1 },
		{ keyPrimary: 43, keySub: 2 },
	]);
});

test('assignBatchKeys treats leading unnumbered pages as front matter', () => {
	const keys = assignBatchKeys([null, null, 1]);
	assert.deepEqual(keys, [
		{ keyPrimary: null, keySub: 1 },
		{ keyPrimary: null, keySub: 2 },
		{ keyPrimary: 1, keySub: 0 },
	]);
});

function mp(overrides: Partial<ManifestPage>): ManifestPage {
	return {
		index: 0,
		seq: 0,
		source: 'x',
		hash: 'h',
		engine: 'gemini',
		status: 'ok',
		markdown: '',
		figures: 0,
		continuesFromPrevious: false,
		continuesOnNext: false,
		printedPageNumber: null,
		keyPrimary: null,
		keySub: 0,
		...overrides,
	};
}

test('sortPages orders front matter first, then by page number', () => {
	const pages = [
		mp({ seq: 3, printedPageNumber: 2, keyPrimary: 2, source: 'p2' }),
		mp({ seq: 1, printedPageNumber: 1, keyPrimary: 1, source: 'p1' }),
		mp({ seq: 2, keyPrimary: null, keySub: 1, source: 'cover' }),
	];
	assert.deepEqual(
		sortPages(pages).map((p) => [p.index, p.source]),
		[
			[1, 'cover'],
			[2, 'p1'],
			[3, 'p2'],
		],
	);
});

function cand(overrides: Partial<NewPage>): NewPage {
	const { index: _i, seq: _s, ...rest } = mp(overrides);
	return rest;
}

test('mergePages appends new pages and continues the sequence', () => {
	const existing = [
		mp({ seq: 1, hash: 'a', printedPageNumber: 1, keyPrimary: 1 }),
	];
	const result = mergePages(
		existing,
		[cand({ hash: 'b', printedPageNumber: 2, keyPrimary: 2 })],
		2,
		true,
	);
	assert.equal(result.pages.length, 2);
	assert.equal(result.nextSeq, 3);
	assert.equal(result.replacements.length, 0);
	assert.equal(result.pages[1].seq, 2);
});

test('mergePages skips duplicate image bytes by replacing in place', () => {
	const existing = [
		mp({
			seq: 1,
			hash: 'a',
			source: 'old',
			printedPageNumber: 1,
			keyPrimary: 1,
		}),
	];
	const result = mergePages(
		existing,
		[cand({ hash: 'a', source: 'new', printedPageNumber: 1, keyPrimary: 1 })],
		2,
		true,
	);
	assert.equal(result.pages.length, 1);
	assert.equal(result.nextSeq, 2);
	assert.equal(result.pages[0].seq, 1);
	assert.equal(result.pages[0].source, 'new');
	assert.equal(result.replacements.length, 0);
});

test('mergePages without dedupe keeps identical-byte pages as separate pages', () => {
	const result = mergePages(
		[],
		[cand({ hash: 'a', source: 'one' }), cand({ hash: 'a', source: 'two' })],
		1,
		false,
	);
	assert.equal(result.pages.length, 2);
	assert.deepEqual(
		result.pages.map((p) => p.source),
		['one', 'two'],
	);
});

test('mergePages replaces a page when its number matches and reports it', () => {
	const existing = [
		mp({
			seq: 1,
			hash: 'a',
			source: 'blurry',
			printedPageNumber: 5,
			keyPrimary: 5,
		}),
	];
	const result = mergePages(
		existing,
		[cand({ hash: 'b', source: 'sharp', printedPageNumber: 5, keyPrimary: 5 })],
		2,
		true,
	);
	assert.equal(result.pages.length, 1);
	assert.equal(result.pages[0].seq, 1);
	assert.equal(result.pages[0].source, 'sharp');
	assert.deepEqual(result.replacements, [
		{ printedPageNumber: 5, oldSource: 'blurry', newSource: 'sharp' },
	]);
});
