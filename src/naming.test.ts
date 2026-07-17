import assert from 'node:assert/strict';
import { test } from 'node:test';
import { sanitizeName } from './naming.ts';

test('keeps a simple name unchanged', () => {
	assert.equal(sanitizeName('my-book'), 'my-book');
});

test('replaces spaces with hyphens', () => {
	assert.equal(sanitizeName('The Great Book'), 'The-Great-Book');
});

test('strips unsafe characters', () => {
	assert.equal(sanitizeName('a/b:c*?d'), 'abcd');
});

test('trims leading and trailing dots and hyphens', () => {
	assert.equal(sanitizeName('--.book.--'), 'book');
});

test("falls back to 'book' when nothing usable remains", () => {
	assert.equal(sanitizeName('///'), 'book');
	assert.equal(sanitizeName('   '), 'book');
});
