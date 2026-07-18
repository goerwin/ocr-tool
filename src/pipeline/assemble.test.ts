import assert from 'node:assert/strict';
import { test } from 'node:test';
import { type AssemblePage, assembleBook, type BookMeta } from './assemble.ts';

function page(
	overrides: Partial<AssemblePage> & { index: number },
): AssemblePage {
	return {
		source: `page${overrides.index}.jpg`,
		markdown: '',
		continuesFromPrevious: false,
		continuesOnNext: false,
		...overrides,
	};
}

const meta: BookMeta = {
	title: 'My Book',
	engine: 'gemini',
	pagesMode: 'alphabetical',
	createdAt: '2026-01-01T00:00:00.000Z',
	sources: ['a.jpg', 'b.jpg'],
};

test('emits YAML front-matter with title, page count, and sources', () => {
	const md = assembleBook(
		[
			page({ index: 1, source: 'a.jpg', markdown: 'Hello.' }),
			page({ index: 2, source: 'b.jpg', markdown: 'World.' }),
		],
		meta,
	);
	assert.ok(md.startsWith('---\n'));
	assert.ok(md.includes("title: 'My Book'"));
	assert.ok(md.includes('engine: gemini'));
	assert.ok(md.includes('pages: 2'));
	assert.ok(md.includes('  - '));
});

test('separates non-continuing pages and anchors each one', () => {
	const md = assembleBook(
		[
			page({ index: 1, source: 'a.jpg', markdown: 'Hello.' }),
			page({ index: 2, source: 'b.jpg', markdown: 'World.' }),
		],
		meta,
	);
	assert.ok(md.includes('<!-- page:001 src="a.jpg" -->\nHello.'));
	assert.ok(md.includes('<!-- page:002 src="b.jpg" -->\nWorld.'));
});

test('merges a paragraph across a page break, anchor placed inline', () => {
	const md = assembleBook(
		[
			page({ index: 1, markdown: 'The cat', continuesOnNext: true }),
			page({ index: 2, markdown: 'sat down.' }),
		],
		meta,
	);
	assert.match(md, /The cat <!-- page:002[^>]*-->sat down\./);
});

test('joins a hyphenated word split across pages', () => {
	const md = assembleBook(
		[
			page({ index: 1, markdown: 'an inter-', continuesOnNext: true }),
			page({ index: 2, markdown: 'national treaty.' }),
		],
		meta,
	);
	assert.match(md, /an inter<!-- page:002[^>]*-->national treaty\./);
});

test('does not merge across a gap in printed page numbers', () => {
	const md = assembleBook(
		[
			page({
				index: 1,
				markdown: 'The cat',
				continuesOnNext: true,
				printedPageNumber: 10,
			}),
			page({ index: 2, markdown: 'sat down.', printedPageNumber: 12 }),
		],
		meta,
	);
	// Page 11 is missing, so the two must stay as separate paragraphs.
	assert.doesNotMatch(md, /The cat <!-- page:002[^>]*-->sat down\./);
	assert.match(md, /The cat\n\n<!-- page:002[^>]*-->\nsat down\./);
});

test('still merges consecutive printed page numbers', () => {
	const md = assembleBook(
		[
			page({
				index: 1,
				markdown: 'The cat',
				continuesOnNext: true,
				printedPageNumber: 10,
			}),
			page({ index: 2, markdown: 'sat down.', printedPageNumber: 11 }),
		],
		meta,
	);
	assert.match(md, /The cat <!-- page:002[^>]*-->sat down\./);
});
