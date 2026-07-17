import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readdir, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import sharp from 'sharp';
import type {
	OcrEngine,
	PageInput,
	PageSource,
	PageTranscription,
} from '../types.ts';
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

/** A deterministic engine so the pipeline can be tested without the network. */
class FakeEngine implements OcrEngine {
	readonly name = 'fake';
	readonly supportsFigures = true;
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

async function makeFixture(): Promise<{ root: string; pages: PageSource[] }> {
	const root = await mkdtemp(path.join(tmpdir(), 'ocr-process-'));
	const photosDir = path.join(root, 'photos');
	await mkdir(photosDir, { recursive: true });

	const pages: PageSource[] = [];
	for (let i = 1; i <= 2; i++) {
		const imagePath = path.join(photosDir, `0${i}.png`);
		await sharp({
			create: { width: 200, height: 300, channels: 3, background: 'white' },
		})
			.png()
			.toFile(imagePath);
		pages.push({
			index: i,
			imagePath,
			mimeType: 'image/png',
			type: 'image',
			origin: `0${i}.png`,
		});
	}
	return { root, pages };
}

test('processBook transcribes, crops, assembles, and writes a manifest', async () => {
	const { root, pages } = await makeFixture();
	try {
		const outputDir = path.join(root, 'out');
		const result = await processBook({
			pages,
			engine: new FakeEngine(),
			outputDir,
			title: 'Test Book',
			pagesMode: 'alphabetical',
			sources: ['photos'],
			concurrency: 2,
			reuseCache: false,
		});

		assert.equal(result.pageCount, 2);
		assert.equal(result.okCount, 2);
		assert.equal(result.figureCount, 1);

		const book = await readFile(result.markdownPath, 'utf8');
		assert.ok(book.includes("title: 'Test Book'"));
		assert.ok(book.includes('Intro.'));
		assert.ok(book.includes('Second page.'));
		assert.match(book, /!\[Figure one\]\(images\/page-001-f1\.png\)/);

		const manifest = JSON.parse(await readFile(result.manifestPath, 'utf8'));
		assert.equal(manifest.pages.length, 2);
		assert.equal(manifest.pages[0].status, 'ok');
		assert.ok(manifest.pages[0].hash);

		const cropped = await readdir(path.join(outputDir, 'images'));
		assert.deepEqual(cropped, ['page-001-f1.png']);
	} finally {
		await rm(root, { recursive: true, force: true });
	}
});

test('processBook reuses cached pages on a second run', async () => {
	const { root, pages } = await makeFixture();
	try {
		const outputDir = path.join(root, 'out');
		const opts = {
			pages,
			outputDir,
			title: 'Test Book',
			pagesMode: 'alphabetical',
			sources: ['photos'],
			concurrency: 2,
		};
		await processBook({ ...opts, engine: new FakeEngine(), reuseCache: false });
		const second = await processBook({
			...opts,
			engine: new FakeEngine(),
			reuseCache: true,
		});
		assert.equal(second.reusedCount, 2);
		assert.equal(second.okCount, 2);
	} finally {
		await rm(root, { recursive: true, force: true });
	}
});
