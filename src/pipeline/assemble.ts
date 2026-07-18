export interface BookMeta {
	title: string;
	engine: string;
	pagesMode: string;
	createdAt: string;
	sources: string[];
}

export interface AssemblePage {
	index: number;
	source: string;
	markdown: string;
	continuesFromPrevious: boolean;
	continuesOnNext: boolean;
	/** Printed page number, or null if none was detected. */
	printedPageNumber?: number | null;
}

/**
 * Assembles per-page markdown into a single document with YAML front-matter and
 * an invisible HTML-comment anchor before each page (so pages can be located
 * for future edits/retries). Pages that continue a paragraph across the break
 * are merged onto the same paragraph (handling hyphenated word splits); the
 * anchor is placed inline so the reading flow is preserved.
 */
export function assembleBook(pages: AssemblePage[], meta: BookMeta): string {
	const body = assembleBody(pages);
	return `${frontMatter(meta, pages.length)}\n\n${body}`;
}

function assembleBody(pages: AssemblePage[]): string {
	let out = '';

	for (let i = 0; i < pages.length; i++) {
		const page = pages[i];
		const anchor = pageAnchor(page);
		const text = page.markdown.trim();

		if (i === 0) {
			out = text ? `${anchor}\n${text}` : anchor;
			continue;
		}

		const prev = pages[i - 1];
		const isContinuation =
			(prev.continuesOnNext || page.continuesFromPrevious) &&
			!hasNumberGap(prev, page);

		if (isContinuation && text) {
			out = mergeInline(out, anchor, text);
		} else if (text) {
			out += `\n\n${anchor}\n${text}`;
		} else {
			out += `\n\n${anchor}`;
		}
	}

	return `${out.trim()}\n`;
}

/**
 * True when two adjacent pages have printed page numbers that are not
 * consecutive, so their paragraphs must not be stitched across the missing
 * page(s). Pages without a detected number are treated as adjacent.
 */
function hasNumberGap(prev: AssemblePage, page: AssemblePage): boolean {
	if (prev.printedPageNumber == null || page.printedPageNumber == null) {
		return false;
	}
	return page.printedPageNumber - prev.printedPageNumber !== 1;
}

function pageAnchor(page: AssemblePage): string {
	// HTML comments cannot contain "--"; collapse any runs to keep them valid.
	const src = page.source.replace(/-{2,}/g, '-');
	return `<!-- page:${String(page.index).padStart(3, '0')} src="${src}" -->`;
}

/**
 * Merges a continuing page onto the accumulated text, placing the page anchor
 * inline at the join. A hyphenated word break is stitched back together.
 */
function mergeInline(previous: string, anchor: string, body: string): string {
	const prevTail = previous.replace(/\s+$/, '');
	const next = body.replace(/^\s+/, '');

	if (/[A-Za-zÀ-ÿ]-$/.test(prevTail) && /^[a-zà-ÿ]/.test(next)) {
		return prevTail.slice(0, -1) + anchor + next;
	}
	return `${prevTail} ${anchor}${next}`;
}

function frontMatter(meta: BookMeta, pageCount: number): string {
	const lines = [
		'---',
		`title: ${yamlString(meta.title)}`,
		`engine: ${meta.engine}`,
		`pagesMode: ${meta.pagesMode}`,
		`pages: ${pageCount}`,
		`createdAt: ${meta.createdAt}`,
		'sources:',
		...meta.sources.map((s) => `  - ${yamlString(s)}`),
		'---',
	];
	return lines.join('\n');
}

function yamlString(value: string): string {
	return `'${value.replace(/'/g, "''")}'`;
}
