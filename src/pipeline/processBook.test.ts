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
import { hashBytes } from './manifest.ts';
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
			accumulate: false,
		});

		assert.equal(result.pageCount, 2);
		assert.equal(result.okCount, 2);
		assert.equal(result.figureCount, 1);

		const book = await readFile(result.markdownPath, 'utf8');
		assert.ok(book.includes("title: 'Test Book'"));
		assert.ok(book.includes('Intro.'));
		assert.ok(book.includes('Second page.'));
		assert.match(book, /!\[Figure one\]\(images\/page-[0-9a-f]{12}-f1\.png\)/);

		const manifest = JSON.parse(await readFile(result.manifestPath, 'utf8'));
		assert.equal(manifest.pages.length, 2);
		assert.equal(manifest.pages[0].status, 'ok');
		assert.ok(manifest.pages[0].hash);

		const cropped = await readdir(path.join(outputDir, 'images'));
		assert.equal(cropped.length, 1);
		assert.match(cropped[0], /^page-[0-9a-f]{12}-f1\.png$/);
	} finally {
		await rm(root, { recursive: true, force: true });
	}
});

/** Fake engine that reports a printed page number looked up by image bytes. */
class NumberedEngine implements OcrEngine {
	readonly name = 'fake';
	readonly supportsFigures = false;
	private readonly numbers: Map<string, number>;
	constructor(numbers: Map<string, number>) {
		this.numbers = numbers;
	}
	async transcribePage(input: PageInput): Promise<PageTranscription> {
		const n = this.numbers.get(hashBytes(input.imageBytes));
		return {
			markdown: `Page ${n ?? '?'}.`,
			figures: [],
			continuesFromPrevious: false,
			continuesOnNext: false,
			printedPageNumber: n,
		};
	}
}

async function makeImage(
	dir: string,
	name: string,
	width: number,
): Promise<{ path: string; hash: string; origin: string }> {
	const p = path.join(dir, name);
	await sharp({
		create: { width, height: 300, channels: 3, background: 'white' },
	})
		.png()
		.toFile(p);
	const bytes = await readFile(p);
	return { path: p, hash: hashBytes(bytes), origin: name };
}

test('auto mode orders by detected page number and accumulates across runs', async () => {
	const root = await mkdtemp(path.join(tmpdir(), 'ocr-auto-'));
	try {
		const photos = path.join(root, 'photos');
		await mkdir(photos, { recursive: true });
		const outputDir = path.join(root, 'out');
		const manifestPath = path.join(outputDir, 'manifest.json');

		// Distinct widths -> distinct bytes -> distinct hashes.
		const a = await makeImage(photos, 'a.png', 201);
		const b = await makeImage(photos, 'b.png', 202);
		const c = await makeImage(photos, 'c.png', 203);
		const numbers = new Map([
			[a.hash, 10],
			[b.hash, 12],
			[c.hash, 11],
		]);

		const src = (info: { path: string; origin: string }, i: number) => ({
			index: i,
			imagePath: info.path,
			mimeType: 'image/png',
			type: 'image' as const,
			origin: info.origin,
		});
		const common = {
			outputDir,
			title: 'T',
			pagesMode: 'auto',
			sources: ['photos'],
			concurrency: 2,
			reuseCache: true,
			accumulate: true,
		};

		// Run 1: pages 10 and 12 (out of numeric order in the manifest already).
		const r1 = await processBook({
			...common,
			engine: new NumberedEngine(numbers),
			pages: [src(a, 1), src(b, 2)],
		});
		assert.equal(r1.pageCount, 2);
		let m = JSON.parse(await readFile(manifestPath, 'utf8'));
		assert.deepEqual(
			m.pages.map((p: { printedPageNumber: number }) => p.printedPageNumber),
			[10, 12],
		);

		// Run 2: add page 11 later; it slots between 10 and 12.
		const r2 = await processBook({
			...common,
			engine: new NumberedEngine(numbers),
			pages: [src(c, 1)],
		});
		assert.equal(r2.pageCount, 3);
		assert.equal(r2.addedCount, 1);
		m = JSON.parse(await readFile(manifestPath, 'utf8'));
		assert.deepEqual(
			m.pages.map((p: { printedPageNumber: number }) => p.printedPageNumber),
			[10, 11, 12],
		);
		assert.deepEqual(
			m.pages.map((p: { index: number }) => p.index),
			[1, 2, 3],
		);

		// Run 3: a retake of page 10 replaces the existing page 10.
		const d = await makeImage(photos, 'd.png', 204);
		numbers.set(d.hash, 10);
		const r3 = await processBook({
			...common,
			engine: new NumberedEngine(numbers),
			pages: [src(d, 1)],
		});
		assert.equal(r3.replacedCount, 1);
		assert.equal(r3.addedCount, 0);
		assert.equal(r3.pageCount, 3);
		m = JSON.parse(await readFile(manifestPath, 'utf8'));
		const page10 = m.pages.find(
			(p: { printedPageNumber: number }) => p.printedPageNumber === 10,
		);
		assert.equal(page10.source, 'd.png');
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
			accumulate: false,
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
