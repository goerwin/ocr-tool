import { promises as fs } from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';
import type { PageSource } from '../types.ts';

/**
 * Default cut offset, in percent of the width. 0 means split at the exact
 * center; positive moves the cut right, negative moves it left.
 */
export const DEFAULT_SPREAD_OFFSET = 0;

/**
 * Parses and validates a cut-offset CLI value into a percentage in (-50, 50).
 * `1` means the cut sits 1% of the width right of center, `-1` means 1% left.
 */
export function parseOffset(value: string): number {
	const n = Number.parseFloat(value);
	if (!Number.isFinite(n) || n <= -50 || n >= 50) {
		throw new Error(
			`Invalid offset: ${value}. Expected a percentage in (-50, 50), ` +
				'where 1 means 1% right of center and -1 means 1% left.',
		);
	}
	return n;
}

/** Half-images are re-encoded as JPEG at this quality. */
const JPEG_QUALITY = 92;

/**
 * Splits each two-page spread photo into a left and right page image, writing
 * both to `workDir`, and returns a new, re-sequenced page list.
 *
 * The cut is a single straight vertical line. By default it falls at the exact
 * center; `offset` (a percentage of the width) nudges it sideways when the
 * spine is not centered in the frame: `+1` moves the cut 1% right, `-1` moves
 * it 1% left. The two halves meet at the cut with no overlap.
 *
 * EXIF orientation is baked into the output so downstream figure boxes (which
 * are normalized to the written image) stay aligned with what the model sees.
 */
export async function splitSpreads(
	pages: PageSource[],
	workDir: string,
	offset: number = DEFAULT_SPREAD_OFFSET,
): Promise<PageSource[]> {
	if (!(offset > -50 && offset < 50)) {
		throw new Error(
			`Invalid spread offset: ${offset}. Expected -50 < offset < 50.`,
		);
	}

	await fs.mkdir(workDir, { recursive: true });

	const out: Omit<PageSource, 'index'>[] = [];
	for (const page of pages) {
		const key = String(page.index).padStart(4, '0');
		const halves = await splitOne(page, workDir, key, offset);
		out.push(...halves);
	}

	return out.map((source, i) => ({ ...source, index: i + 1 }));
}

async function splitOne(
	page: PageSource,
	workDir: string,
	key: string,
	offset: number,
): Promise<Omit<PageSource, 'index'>[]> {
	// Bake EXIF orientation into pixels first, then measure the display image so
	// the split coordinates match what the model (and cropFigures) will see.
	const oriented = await sharp(page.imagePath).rotate().toBuffer();
	const meta = await sharp(oriented).metadata();
	const width = meta.width ?? 0;
	const height = meta.height ?? 0;

	// Too narrow to split meaningfully: keep the original as a single page.
	if (width < 2 || height < 1) {
		return [
			{
				imagePath: page.imagePath,
				mimeType: page.mimeType,
				type: 'image',
				origin: page.origin,
			},
		];
	}

	// Center is 50%; the offset (a percentage) shifts the cut left or right.
	const cut = 0.5 + offset / 100;
	const leftWidth = clampInt(Math.round(width * cut), 1, width - 1);
	const rightWidth = width - leftWidth;

	const left = await writeHalf(oriented, workDir, `spread-${key}-left.jpg`, {
		left: 0,
		top: 0,
		width: leftWidth,
		height,
	});
	const right = await writeHalf(oriented, workDir, `spread-${key}-right.jpg`, {
		left: leftWidth,
		top: 0,
		width: rightWidth,
		height,
	});

	return [
		{
			imagePath: left,
			mimeType: 'image/jpeg',
			type: 'image',
			origin: `${page.origin} [left]`,
		},
		{
			imagePath: right,
			mimeType: 'image/jpeg',
			type: 'image',
			origin: `${page.origin} [right]`,
		},
	];
}

interface Extract {
	left: number;
	top: number;
	width: number;
	height: number;
}

async function writeHalf(
	oriented: Buffer,
	workDir: string,
	fileName: string,
	region: Extract,
): Promise<string> {
	const outPath = path.join(workDir, fileName);
	await sharp(oriented)
		.extract(region)
		.jpeg({ quality: JPEG_QUALITY })
		.toFile(outPath);
	return outPath;
}

function clampInt(value: number, min: number, max: number): number {
	return Math.min(Math.max(value, min), max);
}
