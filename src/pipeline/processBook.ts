import { promises as fs } from 'node:fs';
import path from 'node:path';
import type { OcrEngine, PageSource } from '../types.ts';
import { type AssemblePage, assembleBook } from './assemble.ts';
import { cropFigures } from './cropFigures.ts';
import {
	buildCacheIndex,
	cacheKey,
	hashBytes,
	MANIFEST_FILENAME,
	type Manifest,
	type ManifestPage,
	readManifest,
	writeManifest,
} from './manifest.ts';

const IMAGES_SUBDIR = 'images';
const BOOK_FILENAME = 'book.md';

export interface ProcessBookOptions {
	pages: PageSource[];
	engine: OcrEngine;
	outputDir: string;
	title: string;
	pagesMode: string;
	/** Input labels recorded in the front-matter. */
	sources: string[];
	concurrency: number;
	/** Reuse successful pages from a prior run's manifest (resume). */
	reuseCache: boolean;
	onProgress?: (
		done: number,
		total: number,
		origin: string,
		cached: boolean,
	) => void;
}

export interface ProcessBookResult {
	markdownPath: string;
	manifestPath: string;
	pageCount: number;
	okCount: number;
	failedCount: number;
	figureCount: number;
	reusedCount: number;
}

export async function processBook(
	options: ProcessBookOptions,
): Promise<ProcessBookResult> {
	const { pages, engine, outputDir } = options;
	const imagesDir = path.join(outputDir, IMAGES_SUBDIR);
	const markdownPath = path.join(outputDir, BOOK_FILENAME);
	const manifestPath = path.join(outputDir, MANIFEST_FILENAME);

	await fs.mkdir(outputDir, { recursive: true });

	const prevManifest = await readManifest(manifestPath);
	const cache = options.reuseCache
		? buildCacheIndex(prevManifest)
		: new Map<string, ManifestPage>();

	const manifestPages: ManifestPage[] = new Array(pages.length);
	let done = 0;
	let figureCount = 0;
	let reusedCount = 0;

	try {
		await mapWithConcurrency(pages, options.concurrency, async (page, i) => {
			const bytes = await fs.readFile(page.imagePath);
			const hash = hashBytes(bytes);

			const cached = cache.get(cacheKey(hash, engine.name));
			if (cached) {
				manifestPages[i] = {
					...cached,
					index: page.index,
					source: page.origin,
					sourceType: page.type,
				};
				figureCount += cached.figures;
				reusedCount += 1;
				done += 1;
				options.onProgress?.(done, pages.length, page.origin, true);
				return;
			}

			manifestPages[i] = await transcribeOne(
				page,
				bytes,
				hash,
				engine,
				imagesDir,
			);
			figureCount += manifestPages[i].figures;
			done += 1;
			options.onProgress?.(done, pages.length, page.origin, false);
		});
	} finally {
		await engine.close?.();
	}

	const createdAt = prevManifest?.createdAt ?? new Date().toISOString();
	const updatedAt = new Date().toISOString();

	const assemblePages: AssemblePage[] = manifestPages.map((p) => ({
		index: p.index,
		source: p.source,
		markdown: p.markdown,
		continuesFromPrevious: p.continuesFromPrevious,
		continuesOnNext: p.continuesOnNext,
	}));
	const markdown = assembleBook(assemblePages, {
		title: options.title,
		engine: engine.name,
		pagesMode: options.pagesMode,
		createdAt,
		sources: options.sources,
	});
	await fs.writeFile(markdownPath, markdown, 'utf8');

	const manifest: Manifest = {
		title: options.title,
		engine: engine.name,
		pagesMode: options.pagesMode,
		createdAt,
		updatedAt,
		pages: manifestPages,
	};
	await writeManifest(manifestPath, manifest);

	const okCount = manifestPages.filter((p) => p.status === 'ok').length;
	return {
		markdownPath,
		manifestPath,
		pageCount: pages.length,
		okCount,
		failedCount: pages.length - okCount,
		figureCount,
		reusedCount,
	};
}

async function transcribeOne(
	page: PageSource,
	bytes: Buffer,
	hash: string,
	engine: OcrEngine,
	imagesDir: string,
): Promise<ManifestPage> {
	const base = {
		index: page.index,
		source: page.origin,
		sourceType: page.type,
		hash,
		engine: engine.name,
	};

	try {
		const t = await engine.transcribePage({
			imageBytes: bytes,
			mimeType: page.mimeType,
			pageNumber: page.index,
		});

		let markdown = t.markdown;
		let figures = 0;
		if (engine.supportsFigures && t.figures.length > 0) {
			const { crops } = await cropFigures(
				page.imagePath,
				t.figures,
				imagesDir,
				page.index,
				IMAGES_SUBDIR,
			);
			markdown = substituteFigures(t.markdown, t.figures, crops);
			figures = crops.length;
		}

		return {
			...base,
			status: 'ok',
			markdown,
			figures,
			continuesFromPrevious: t.continuesFromPrevious,
			continuesOnNext: t.continuesOnNext,
		};
	} catch (err) {
		return {
			...base,
			status: 'failed',
			markdown: '',
			figures: 0,
			continuesFromPrevious: false,
			continuesOnNext: false,
			error: err instanceof Error ? err.message : String(err),
		};
	}
}

/**
 * Replaces `{{FIGURE:<id>}}` placeholders with Markdown image references to the
 * cropped files. If a figure could not be cropped, the placeholder is replaced
 * with an italic note so the reading flow is not broken.
 */
export function substituteFigures(
	markdown: string,
	figures: { id: string; caption?: string }[],
	crops: { id: string; relativePath: string }[],
): string {
	const cropById = new Map(crops.map((c) => [c.id, c.relativePath]));
	const captionById = new Map(figures.map((f) => [f.id, f.caption ?? '']));

	let result = markdown.replace(
		/\{\{FIGURE:([^}]+)\}\}/g,
		(_match, rawId: string) => {
			const id = rawId.trim();
			const relativePath = cropById.get(id);
			const caption = captionById.get(id) ?? '';
			if (relativePath) {
				return `![${escapeAlt(caption || id)}](${relativePath})`;
			}
			return `*[figure ${id} could not be extracted]*`;
		},
	);

	for (const crop of crops) {
		const token = `](${crop.relativePath})`;
		if (!result.includes(token)) {
			const caption = captionById.get(crop.id) ?? '';
			result += `\n\n![${escapeAlt(caption || crop.id)}](${crop.relativePath})`;
		}
	}

	return result;
}

function escapeAlt(text: string): string {
	return text.replace(/\r?\n/g, ' ').replace(/[[\]]/g, '').trim();
}

/** Runs `fn` over items with a bounded number of concurrent executions. */
async function mapWithConcurrency<T>(
	items: T[],
	concurrency: number,
	fn: (item: T, index: number) => Promise<void>,
): Promise<void> {
	const limit = Math.max(1, concurrency);
	let cursor = 0;

	async function worker(): Promise<void> {
		while (cursor < items.length) {
			const index = cursor++;
			await fn(items[index], index);
		}
	}

	await Promise.all(
		Array.from({ length: Math.min(limit, items.length) }, worker),
	);
}
