import { promises as fs } from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';
import type { PageSource } from '../types.ts';

/** Default fraction of the width each half extends past the center. */
export const DEFAULT_SPREAD_OVERLAP = 0.02;

/** Parses and validates an overlap CLI value into a fraction in [0, 0.5). */
export function parseOverlap(value: string): number {
	const n = Number.parseFloat(value);
	if (!Number.isFinite(n) || n < 0 || n >= 0.5) {
		throw new Error(
			`Invalid overlap: ${value}. Expected a number in [0, 0.5).`,
		);
	}
	return n;
}

/** Half-images are re-encoded as JPEG at this quality. */
const JPEG_QUALITY = 92;

/**
 * Splits each two-page spread photo down the middle into a left and right page
 * image, writing both to `workDir`, and returns a new, re-sequenced page list.
 *
 * The cut is a straight vertical center split. Because a spread is rarely framed
 * perfectly and the spine gutter drifts, each half extends `overlap` (a fraction
 * of the width) past the center so inner-margin text is never clipped; the
 * overlap falls in the blank gutter rather than duplicating words.
 *
 * EXIF orientation is baked into the output so downstream figure boxes (which
 * are normalized to the written image) stay aligned with what the model sees.
 */
export async function splitSpreads(
	pages: PageSource[],
	workDir: string,
	overlap: number = DEFAULT_SPREAD_OVERLAP,
): Promise<PageSource[]> {
	if (!(overlap >= 0 && overlap < 0.5)) {
		throw new Error(
			`Invalid spread overlap: ${overlap}. Expected 0 <= overlap < 0.5.`,
		);
	}

	await fs.mkdir(workDir, { recursive: true });

	const out: Omit<PageSource, 'index'>[] = [];
	for (const page of pages) {
		const key = String(page.index).padStart(4, '0');
		const halves = await splitOne(page, workDir, key, overlap);
		out.push(...halves);
	}

	return out.map((source, i) => ({ ...source, index: i + 1 }));
}

async function splitOne(
	page: PageSource,
	workDir: string,
	key: string,
	overlap: number,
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

	const leftWidth = clampInt(Math.round(width * (0.5 + overlap)), 1, width);
	const rightLeft = clampInt(Math.round(width * (0.5 - overlap)), 0, width - 1);
	const rightWidth = width - rightLeft;

	const left = await writeHalf(oriented, workDir, `spread-${key}-left.jpg`, {
		left: 0,
		top: 0,
		width: leftWidth,
		height,
	});
	const right = await writeHalf(oriented, workDir, `spread-${key}-right.jpg`, {
		left: rightLeft,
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
