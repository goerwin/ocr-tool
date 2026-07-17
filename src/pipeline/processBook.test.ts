import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readdir, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import sharp from 'sharp';
import type { PageInput, PageTranscription, VisionProvider } from '../types.ts';
import { processBook, substituteFigures } from './processBook.ts';

test('substituteFigures replaces a placeholder with an image reference', () => {
	const out = substituteFigures(
		'Intro.\n\n{{FIGURE:fig-1}}\n\nOutro.',
		[{ id: 'fig-1', caption: 'A cat' }],
		[{ id: 'fig-1', relativePath: 'images/page-001-fig-1.png' }],
	);
	assert.ok(out.includes('![A cat](images/page-001-fig-1.png)'));
	assert.ok(!out.includes('{{FIGURE'));
});

test('substituteFigures notes figures that could not be cropped', () => {
	const out = substituteFigures('{{FIGURE:fig-2}}', [{ id: 'fig-2' }], []);
	assert.equal(out, '*[figure fig-2 could not be extracted]*');
});

test('substituteFigures appends crops that were never referenced inline', () => {
	const out = substituteFigures(
		'Body text with no placeholder.',
		[{ id: 'fig-3', caption: 'orphan' }],
		[{ id: 'fig-3', relativePath: 'images/x.png' }],
	);
	assert.ok(out.trimEnd().endsWith('![orphan](images/x.png)'));
});

/** A deterministic provider so the pipeline can be tested without the network. */
class FakeProvider implements VisionProvider {
	readonly name = 'fake';
	async transcribePage(input: PageInput): Promise<PageTranscription> {
		if (input.pageNumber === 1) {
			return {
				markdown: 'Intro.\n\n{{FIGURE:f1}}',
				figures: [
					{ id: 'f1', box: [100, 100, 500, 500], caption: 'Figure one' },
				],
				continuesFromPrevious: false,
				continuesOnNext: false,
			};
		}
		return {
			markdown: 'Second page.',
			figures: [],
			continuesFromPrevious: false,
			continuesOnNext: false,
		};
	}
}

test('processBook transcribes, crops, and assembles a book', async () => {
	const root = await mkdtemp(path.join(tmpdir(), 'ocr-tool-'));
	try {
		const photosDir = path.join(root, 'photos');
		const outputDir = path.join(root, 'out');
		await mkdir(photosDir, { recursive: true });
		await sharp({
			create: { width: 200, height: 300, channels: 3, background: 'white' },
		})
			.png()
			.toFile(path.join(photosDir, '01.png'));
		await sharp({
			create: { width: 200, height: 300, channels: 3, background: 'white' },
		})
			.png()
			.toFile(path.join(photosDir, '02.png'));

		const result = await processBook({
			photosDir,
			outputDir,
			provider: new FakeProvider(),
			concurrency: 2,
			pageMarkers: false,
		});

		assert.equal(result.pageCount, 2);
		assert.equal(result.figureCount, 1);
		assert.equal(result.skippedFigures, 0);

		const book = await readFile(result.markdownPath, 'utf8');
		assert.ok(book.includes('Intro.'));
		assert.ok(book.includes('Second page.'));
		assert.match(book, /!\[Figure one\]\(images\/page-001-f1\.png\)/);

		const cropped = await readdir(path.join(outputDir, 'images'));
		assert.deepEqual(cropped, ['page-001-f1.png']);
	} finally {
		await rm(root, { recursive: true, force: true });
	}
});
