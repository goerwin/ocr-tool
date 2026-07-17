import { execFile } from 'node:child_process';
import { promises as fs } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { promisify } from 'node:util';
import sharp from 'sharp';

const execFileAsync = promisify(execFile);

// ffmpeg-static is a CommonJS module whose `module.exports` is the binary path
// string (or null). Load it via require to avoid ESM default-interop issues.
const ffmpegPath: string | null = createRequire(import.meta.url)(
	'ffmpeg-static',
);

export interface VideoFrameSelectionOptions {
	/** Frames sampled per second from the video. */
	fps: number;
	/** Consecutive similar frames required to count as a held (readable) page. */
	minStableFrames: number;
	/** Mean abs pixel diff (0-255) below which two frames are "the same". */
	motionThreshold: number;
	/** Diff below which a page is considered a duplicate of the previous page. */
	dupThreshold: number;
}

export const DEFAULT_VIDEO_OPTIONS: VideoFrameSelectionOptions = {
	fps: 3,
	minStableFrames: 2,
	motionThreshold: 8,
	dupThreshold: 4,
};

export interface SelectedFrame {
	path: string;
	/** Approximate timestamp in seconds. */
	time: number;
}

/**
 * Extracts page images from a video: samples frames with ffmpeg, then keeps one
 * sharp, stable frame per "held page" while dropping motion-blurred transition
 * frames and duplicates.
 */
export async function extractPagesFromVideo(
	videoPath: string,
	framesDir: string,
	options: VideoFrameSelectionOptions,
): Promise<SelectedFrame[]> {
	if (!ffmpegPath) {
		throw new Error('ffmpeg binary not found (ffmpeg-static failed to load).');
	}
	await fs.mkdir(framesDir, { recursive: true });

	const pattern = path.join(framesDir, 'raw-%05d.png');
	await execFileAsync(ffmpegPath, [
		'-i',
		videoPath,
		'-vf',
		`fps=${options.fps}`,
		'-y',
		pattern,
	]);

	const rawFrames = (await fs.readdir(framesDir))
		.filter((f) => /^raw-\d+\.png$/.test(f))
		.sort()
		.map((f) => path.join(framesDir, f));
	if (rawFrames.length === 0) return [];

	const sigs = await mapLimit(rawFrames, 8, analyzeFrame);
	const selectedIdx = selectFrames(sigs, options);

	const results: SelectedFrame[] = [];
	for (let i = 0; i < selectedIdx.length; i++) {
		const idx = selectedIdx[i];
		const outPath = path.join(
			framesDir,
			`page-${String(i + 1).padStart(4, '0')}.png`,
		);
		await fs.rename(rawFrames[idx], outPath);
		results.push({ path: outPath, time: idx / options.fps });
	}
	await Promise.all(
		rawFrames.map(async (f, i) => {
			if (!selectedIdx.includes(i)) await fs.rm(f, { force: true });
		}),
	);

	return results;
}

interface FrameSignature {
	/** 32x32 grayscale thumbnail for cheap frame-to-frame comparison. */
	pixels: Uint8Array;
	/** Laplacian variance - higher means sharper (less motion blur). */
	sharpness: number;
}

async function analyzeFrame(file: string): Promise<FrameSignature> {
	const thumb = await sharp(file)
		.greyscale()
		.resize(32, 32, { fit: 'fill' })
		.raw()
		.toBuffer();

	const laplacian = await sharp(file)
		.greyscale()
		.resize(256, 256, { fit: 'inside' })
		.convolve({ width: 3, height: 3, kernel: [0, 1, 0, 1, -4, 1, 0, 1, 0] })
		.raw()
		.toBuffer();

	return {
		pixels: new Uint8Array(thumb),
		sharpness: variance(laplacian),
	};
}

function selectFrames(
	sigs: FrameSignature[],
	options: VideoFrameSelectionOptions,
): number[] {
	const n = sigs.length;
	const selected: number[] = [];
	let lastAccepted: Uint8Array | null = null;

	let i = 0;
	while (i < n) {
		let j = i + 1;
		while (
			j < n &&
			meanAbsDiff(sigs[j - 1].pixels, sigs[j].pixels) < options.motionThreshold
		) {
			j++;
		}

		if (j - i >= options.minStableFrames) {
			let best = i;
			for (let k = i + 1; k < j; k++) {
				if (sigs[k].sharpness > sigs[best].sharpness) best = k;
			}
			if (
				!lastAccepted ||
				meanAbsDiff(lastAccepted, sigs[best].pixels) >= options.dupThreshold
			) {
				selected.push(best);
				lastAccepted = sigs[best].pixels;
			}
		}
		i = j;
	}

	if (selected.length === 0 && n > 0) {
		let best = 0;
		for (let k = 1; k < n; k++) {
			if (sigs[k].sharpness > sigs[best].sharpness) best = k;
		}
		selected.push(best);
	}

	return selected;
}

function meanAbsDiff(a: Uint8Array, b: Uint8Array): number {
	const len = Math.min(a.length, b.length);
	if (len === 0) return 0;
	let sum = 0;
	for (let i = 0; i < len; i++) sum += Math.abs(a[i] - b[i]);
	return sum / len;
}

function variance(buf: Buffer): number {
	if (buf.length === 0) return 0;
	let sum = 0;
	for (let i = 0; i < buf.length; i++) sum += buf[i];
	const mean = sum / buf.length;
	let acc = 0;
	for (let i = 0; i < buf.length; i++) {
		const d = buf[i] - mean;
		acc += d * d;
	}
	return acc / buf.length;
}

async function mapLimit<T, R>(
	items: T[],
	limit: number,
	fn: (item: T) => Promise<R>,
): Promise<R[]> {
	const results: R[] = new Array(items.length);
	let cursor = 0;
	async function worker(): Promise<void> {
		while (cursor < items.length) {
			const index = cursor++;
			results[index] = await fn(items[index]);
		}
	}
	await Promise.all(
		Array.from({ length: Math.min(limit, items.length) }, worker),
	);
	return results;
}
