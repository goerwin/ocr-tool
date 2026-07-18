import { createHash } from 'node:crypto';
import { promises as fs } from 'node:fs';

/** Per-page record used for assembly, resume, retries, and accumulation. */
export interface ManifestPage {
	/** Display order in the assembled book (1-based), derived after sorting. */
	index: number;
	/** Stable insertion order across runs, used as a sort tiebreaker. */
	seq: number;
	/** Human-readable source, e.g. "page3.jpg". */
	source: string;
	/** sha256 of the page image bytes, used as the cache key. */
	hash: string;
	engine: string;
	status: 'ok' | 'failed';
	/** Assembled per-page markdown (figures already substituted). */
	markdown: string;
	figures: number;
	continuesFromPrevious: boolean;
	continuesOnNext: boolean;
	/** Printed page number detected on the photo, or null if none was found. */
	printedPageNumber: number | null;
	/**
	 * Primary sort key. For a numbered page it is the printed page number; for an
	 * unnumbered page it is the number of the page it is anchored after, or null
	 * when it precedes any numbered page (front matter).
	 */
	keyPrimary: number | null;
	/** Sub-order within a primary key: 0 for numbered pages, 1,2,... otherwise. */
	keySub: number;
	error?: string;
}

export interface Manifest {
	title: string;
	engine: string;
	pagesMode: string;
	createdAt: string;
	updatedAt: string;
	/** Next stable sequence number to assign to a newly added page. */
	nextSeq: number;
	pages: ManifestPage[];
}

export const MANIFEST_FILENAME = 'manifest.json';

export function hashBytes(bytes: Buffer): string {
	return createHash('sha256').update(bytes).digest('hex');
}

export async function readManifest(filePath: string): Promise<Manifest | null> {
	try {
		const raw = await fs.readFile(filePath, 'utf8');
		return JSON.parse(raw) as Manifest;
	} catch {
		return null;
	}
}

export async function writeManifest(
	filePath: string,
	manifest: Manifest,
): Promise<void> {
	await fs.writeFile(
		filePath,
		`${JSON.stringify(manifest, null, 2)}\n`,
		'utf8',
	);
}

/**
 * Index of reusable pages from a previous run, keyed by `hash:engine` so a page
 * is only reused when both its image bytes and the engine match.
 */
export function buildCacheIndex(
	manifest: Manifest | null,
): Map<string, ManifestPage> {
	const index = new Map<string, ManifestPage>();
	if (!manifest) return index;
	for (const page of manifest.pages) {
		if (page.status === 'ok') {
			index.set(cacheKey(page.hash, page.engine), page);
		}
	}
	return index;
}

export function cacheKey(hash: string, engine: string): string {
	return `${hash}:${engine}`;
}
