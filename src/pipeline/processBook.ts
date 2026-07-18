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
import {
	assignBatchKeys,
	mergePages,
	type NewPage,
	type Replacement,
	sortPages,
} from './pageOrder.ts';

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
	/**
	 * Accumulate into the existing book: keep pages from prior runs and merge the
	 * new photos by detected page number. When false the book is rebuilt from
	 * only the current inputs.
	 */
	accumulate: boolean;
	onProgress?: (
		done: number,
		total: number,
		origin: string,
		cached: boolean,
	) => void;
	onReplace?: (replacement: Replacement) => void;
}

export interface ProcessBookResult {
	markdownPath: string;
	manifestPath: string;
	/** Total pages in the assembled book after this run. */
	pageCount: number;
	okCount: number;
	failedCount: number;
	/** Total figures embedded in the book. */
	figureCount: number;
	/** Pages added to the book this run. */
	addedCount: number;
	/** Pages replaced by a retake this run. */
	replacedCount: number;
	/** Inputs already present or served from cache (not re-transcribed). */
	reusedCount: number;
}

/** A page's transcription before its sort key and sequence are assigned. */
type ResolvedPage = Omit<NewPage, 'keyPrimary' | 'keySub'>;

interface Outcome {
	number: number | null;
	cached: boolean;
	/** Already in the accumulated book; left untouched (no candidate). */
	present: boolean;
	resolved?: ResolvedPage;
}

export async function processBook(
	options: ProcessBookOptions,
): Promise<ProcessBookResult> {
	const { pages, engine, outputDir } = options;
	const isAuto = options.pagesMode === 'auto';
	const imagesDir = path.join(outputDir, IMAGES_SUBDIR);
	const markdownPath = path.join(outputDir, BOOK_FILENAME);
	const manifestPath = path.join(outputDir, MANIFEST_FILENAME);

	await fs.mkdir(outputDir, { recursive: true });

	const prevManifest = options.reuseCache
		? await readManifest(manifestPath)
		: null;
	const cache = buildCacheIndex(prevManifest);
	const base: ManifestPage[] =
		options.accumulate && prevManifest ? prevManifest.pages : [];

	const outcomes: Outcome[] = new Array(pages.length);
	let done = 0;

	try {
		await mapWithConcurrency(pages, options.concurrency, async (page, i) => {
			const bytes = await fs.readFile(page.imagePath);
			const hash = hashBytes(bytes);
			const cached = cache.get(cacheKey(hash, engine.name));

			if (options.accumulate && cached) {
				outcomes[i] = {
					number: isAuto ? cached.printedPageNumber : null,
					cached: true,
					present: true,
				};
			} else if (cached) {
				const number = isAuto ? cached.printedPageNumber : null;
				outcomes[i] = {
					number,
					cached: true,
					present: false,
					resolved: reuseResolved(cached, page.origin, number),
				};
			} else {
				const resolved = await transcribeOne(
					page,
					bytes,
					hash,
					engine,
					imagesDir,
					isAuto,
				);
				outcomes[i] = {
					number: resolved.printedPageNumber,
					cached: false,
					present: false,
					resolved,
				};
			}

			done += 1;
			options.onProgress?.(done, pages.length, page.origin, outcomes[i].cached);
		});
	} finally {
		await engine.close?.();
	}

	const keys = isAuto
		? assignBatchKeys(outcomes.map((o) => o.number))
		: outcomes.map(() => ({ keyPrimary: null, keySub: 0 }));

	const candidates: NewPage[] = [];
	outcomes.forEach((outcome, i) => {
		if (outcome.present || !outcome.resolved) return;
		candidates.push({
			...outcome.resolved,
			keyPrimary: keys[i].keyPrimary,
			keySub: keys[i].keySub,
		});
	});

	const startSeq = base.length
		? (prevManifest?.nextSeq ?? maxSeq(base) + 1)
		: 1;
	const merged = mergePages(base, candidates, startSeq, isAuto);
	for (const replacement of merged.replacements) {
		options.onReplace?.(replacement);
	}
	const sorted = sortPages(merged.pages);

	const createdAt = prevManifest?.createdAt ?? new Date().toISOString();
	const updatedAt = new Date().toISOString();

	const assemblePages: AssemblePage[] = sorted.map((p) => ({
		index: p.index,
		source: p.source,
		markdown: p.markdown,
		continuesFromPrevious: p.continuesFromPrevious,
		continuesOnNext: p.continuesOnNext,
		printedPageNumber: p.printedPageNumber,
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
		nextSeq: merged.nextSeq,
		pages: sorted,
	};
	await writeManifest(manifestPath, manifest);

	const okCount = sorted.filter((p) => p.status === 'ok').length;
	const figureCount = sorted.reduce((sum, p) => sum + p.figures, 0);
	const reusedCount = outcomes.filter((o) => o.cached).length;

	return {
		markdownPath,
		manifestPath,
		pageCount: sorted.length,
		okCount,
		failedCount: sorted.length - okCount,
		figureCount,
		addedCount: merged.nextSeq - startSeq,
		replacedCount: merged.replacements.length,
		reusedCount,
	};
}

/** Builds a resolved page from a cached manifest entry (resume / rebuild). */
function reuseResolved(
	cached: ManifestPage,
	source: string,
	number: number | null,
): ResolvedPage {
	return {
		source,
		hash: cached.hash,
		engine: cached.engine,
		status: cached.status,
		markdown: cached.markdown,
		figures: cached.figures,
		continuesFromPrevious: cached.continuesFromPrevious,
		continuesOnNext: cached.continuesOnNext,
		printedPageNumber: number,
	};
}

async function transcribeOne(
	page: PageSource,
	bytes: Buffer,
	hash: string,
	engine: OcrEngine,
	imagesDir: string,
	isAuto: boolean,
): Promise<ResolvedPage> {
	const base = {
		source: page.origin,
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
				hash.slice(0, 12),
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
			printedPageNumber: isAuto ? (t.printedPageNumber ?? null) : null,
		};
	} catch (err) {
		return {
			...base,
			status: 'failed',
			markdown: '',
			figures: 0,
			continuesFromPrevious: false,
			continuesOnNext: false,
			printedPageNumber: null,
			error: err instanceof Error ? err.message : String(err),
		};
	}
}

function maxSeq(pages: ManifestPage[]): number {
	return pages.reduce((max, p) => Math.max(max, p.seq), 0);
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
