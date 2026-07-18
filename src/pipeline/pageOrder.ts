import type { ManifestPage } from './manifest.ts';

/** A page ready to be merged into the manifest (no order assigned yet). */
export type NewPage = Omit<ManifestPage, 'index' | 'seq'>;

export interface BatchKey {
	keyPrimary: number | null;
	keySub: number;
}

/**
 * Assigns sort keys to a batch of pages in the order they were photographed
 * (input order). A numbered page keys to (number, 0). An unnumbered page anchors
 * to the number of the last numbered page before it, with an increasing
 * sub-order; unnumbered pages that precede any number are front matter
 * (keyPrimary null).
 */
export function assignBatchKeys(numbers: (number | null)[]): BatchKey[] {
	const keys: BatchKey[] = [];
	let lastNumber: number | null = null;
	let sub = 0;

	for (const n of numbers) {
		if (n != null) {
			lastNumber = n;
			sub = 0;
			keys.push({ keyPrimary: n, keySub: 0 });
		} else {
			sub += 1;
			keys.push({ keyPrimary: lastNumber, keySub: sub });
		}
	}

	return keys;
}

/**
 * Orders pages by their sort key: front-matter pages (null primary) first, then
 * by printed page number, then by sub-order, then by stable insertion sequence.
 */
export function comparePages(a: ManifestPage, b: ManifestPage): number {
	const ap = a.keyPrimary;
	const bp = b.keyPrimary;
	if (ap == null && bp != null) return -1;
	if (ap != null && bp == null) return 1;
	if (ap != null && bp != null && ap !== bp) return ap - bp;
	if (a.keySub !== b.keySub) return a.keySub - b.keySub;
	return a.seq - b.seq;
}

/** Returns a sorted copy with 1-based display `index` reassigned. */
export function sortPages(pages: ManifestPage[]): ManifestPage[] {
	return [...pages].sort(comparePages).map((p, i) => ({ ...p, index: i + 1 }));
}

export interface Replacement {
	printedPageNumber: number | null;
	oldSource: string;
	newSource: string;
}

export interface MergeResult {
	/** Union of existing and new pages, unsorted. Use {@link sortPages}. */
	pages: ManifestPage[];
	nextSeq: number;
	replacements: Replacement[];
}

/**
 * Merges freshly processed pages into the accumulated set.
 *
 * With `dedupe` (page-number/auto mode), a candidate replaces an existing page
 * when its image bytes match (a retry of the same photo) or, failing that, when
 * its printed page number matches (a retake of that page, reported as a
 * replacement). Without `dedupe` (alphabetical mode) every candidate is its own
 * page and is simply appended.
 */
export function mergePages(
	existing: ManifestPage[],
	candidates: NewPage[],
	startSeq: number,
	dedupe: boolean,
): MergeResult {
	const working: ManifestPage[] = existing.map((p) => ({ ...p }));
	const replacements: Replacement[] = [];
	let nextSeq = startSeq;

	for (const cand of candidates) {
		if (dedupe) {
			const byHash = working.findIndex(
				(p) => p.hash === cand.hash && p.engine === cand.engine,
			);
			if (byHash !== -1) {
				working[byHash] = { ...cand, seq: working[byHash].seq, index: 0 };
				continue;
			}

			if (cand.printedPageNumber != null) {
				const byNumber = working.findIndex(
					(p) => p.printedPageNumber === cand.printedPageNumber,
				);
				if (byNumber !== -1) {
					replacements.push({
						printedPageNumber: cand.printedPageNumber,
						oldSource: working[byNumber].source,
						newSource: cand.source,
					});
					working[byNumber] = { ...cand, seq: working[byNumber].seq, index: 0 };
					continue;
				}
			}
		}

		working.push({ ...cand, seq: nextSeq, index: 0 });
		nextSeq += 1;
	}

	return { pages: working, nextSeq, replacements };
}
