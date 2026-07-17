import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { ProcessedPage } from '../types.ts';
import { assembleMarkdown } from './assemble.ts';

function page(
	overrides: Partial<ProcessedPage> & { pageNumber: number },
): ProcessedPage {
	return {
		markdown: '',
		figures: [],
		continuesFromPrevious: false,
		continuesOnNext: false,
		sourceFile: `page${overrides.pageNumber}.jpg`,
		...overrides,
	};
}

test('separates non-continuing pages with a blank line', () => {
	const md = assembleMarkdown(
		[
			page({ pageNumber: 1, markdown: 'Hello.' }),
			page({ pageNumber: 2, markdown: 'World.' }),
		],
		{ pageMarkers: false },
	);
	assert.equal(md, 'Hello.\n\nWorld.\n');
});

test('merges a paragraph that continues onto the next page', () => {
	const md = assembleMarkdown(
		[
			page({ pageNumber: 1, markdown: 'The cat', continuesOnNext: true }),
			page({ pageNumber: 2, markdown: 'sat down.' }),
		],
		{ pageMarkers: false },
	);
	assert.equal(md, 'The cat sat down.\n');
});

test('merges when the next page starts mid-paragraph', () => {
	const md = assembleMarkdown(
		[
			page({ pageNumber: 1, markdown: 'The cat' }),
			page({
				pageNumber: 2,
				markdown: 'sat down.',
				continuesFromPrevious: true,
			}),
		],
		{ pageMarkers: false },
	);
	assert.equal(md, 'The cat sat down.\n');
});

test('joins a hyphenated word split across pages', () => {
	const md = assembleMarkdown(
		[
			page({ pageNumber: 1, markdown: 'an inter-', continuesOnNext: true }),
			page({ pageNumber: 2, markdown: 'national treaty.' }),
		],
		{ pageMarkers: false },
	);
	assert.equal(md, 'an international treaty.\n');
});

test('inserts page markers at non-continuation boundaries', () => {
	const md = assembleMarkdown(
		[
			page({ pageNumber: 1, markdown: 'A' }),
			page({ pageNumber: 2, markdown: 'B' }),
		],
		{ pageMarkers: true },
	);
	assert.ok(md.includes('<!-- page 2 (page2.jpg) -->'));
});

test('skips empty pages when not emitting markers', () => {
	const md = assembleMarkdown(
		[
			page({ pageNumber: 1, markdown: 'Only content.' }),
			page({ pageNumber: 2, markdown: '   ' }),
		],
		{ pageMarkers: false },
	);
	assert.equal(md, 'Only content.\n');
});
