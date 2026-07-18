import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import sharp from 'sharp';
import type { PageSource } from '../types.ts';
import { splitSpreads } from './splitSpreads.ts';

/** Builds a spread image: left half red, right half blue. */
async function makeSpread(
	filePath: string,
	width: number,
	height: number,
): Promise<void> {
	const leftHalf = await sharp({
		create: {
			width: Math.floor(width / 2),
			height,
			channels: 3,
			background: { r: 255, g: 0, b: 0 },
		},
	})
		.png()
		.toBuffer();
	// Full-width blue canvas, then paint the left half red on top.
	await sharp({
		create: {
			width,
			height,
			channels: 3,
			background: { r: 0, g: 0, b: 255 },
		},
	})
		.composite([{ input: leftHalf, left: 0, top: 0 }])
		.png()
		.toFile(filePath);
}

async function meanColor(
	filePath: string,
): Promise<{ r: number; g: number; b: number }> {
	const { data, info } = await sharp(filePath)
		.raw()
		.toBuffer({ resolveWithObject: true });
	let r = 0;
	let g = 0;
	let b = 0;
	const px = info.width * info.height;
	for (let i = 0; i < data.length; i += info.channels) {
		r += data[i];
		g += data[i + 1];
		b += data[i + 2];
	}
	return { r: r / px, g: g / px, b: b / px };
}

test('splits each spread into left/right pages in order', async () => {
	const dir = await mkdtemp(path.join(tmpdir(), 'ocr-split-'));
	try {
		const spreadPath = path.join(dir, 'p1.png');
		await makeSpread(spreadPath, 200, 100);

		const pages: PageSource[] = [
			{
				index: 1,
				imagePath: spreadPath,
				mimeType: 'image/png',
				type: 'image',
				origin: 'p1.png',
			},
		];

		const work = path.join(dir, 'pages');
		const result = await splitSpreads(pages, work, 0);

		assert.equal(result.length, 2);
		assert.deepEqual(
			result.map((p) => p.index),
			[1, 2],
		);
		assert.deepEqual(
			result.map((p) => p.origin),
			['p1.png [left]', 'p1.png [right]'],
		);
		for (const p of result) assert.equal(p.mimeType, 'image/jpeg');

		// Left half is predominantly red, right half predominantly blue.
		const left = await meanColor(result[0].imagePath);
		const right = await meanColor(result[1].imagePath);
		assert.ok(
			left.r > left.b,
			`left should be red-dominant: ${left.r}/${left.b}`,
		);
		assert.ok(
			right.b > right.r,
			`right should be blue-dominant: ${right.b}/${right.r}`,
		);
	} finally {
		await rm(dir, { recursive: true, force: true });
	}
});

test('offset shifts the cut sideways without overlap', async () => {
	const dir = await mkdtemp(path.join(tmpdir(), 'ocr-split-'));
	try {
		const spreadPath = path.join(dir, 'p1.png');
		await makeSpread(spreadPath, 200, 100);

		const pages: PageSource[] = [
			{
				index: 1,
				imagePath: spreadPath,
				mimeType: 'image/png',
				type: 'image',
				origin: 'p1.png',
			},
		];

		// +10 => cut at 60% of 200 = 120px left page, 80px right page.
		const result = await splitSpreads(pages, path.join(dir, 'pages'), 10);
		const leftMeta = await sharp(result[0].imagePath).metadata();
		const rightMeta = await sharp(result[1].imagePath).metadata();

		assert.equal(leftMeta.width, 120);
		assert.equal(rightMeta.width, 80);
		// Halves meet exactly at the cut: no overlap, no gap.
		assert.equal((leftMeta.width ?? 0) + (rightMeta.width ?? 0), 200);
	} finally {
		await rm(dir, { recursive: true, force: true });
	}
});

test('rejects out-of-range offset', async () => {
	await assert.rejects(() => splitSpreads([], 'unused', 50));
	await assert.rejects(() => splitSpreads([], 'unused', -50));
});
