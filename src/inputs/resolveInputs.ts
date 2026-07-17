import { promises as fs } from 'node:fs';
import path from 'node:path';
import type { PageSource } from '../types.ts';
import {
	imageMimeType,
	isImageFile,
	isVideoFile,
	listFolderImages,
} from './images.ts';
import {
	DEFAULT_VIDEO_OPTIONS,
	extractPagesFromVideo,
	type VideoFrameSelectionOptions,
} from './video.ts';

export type PagesMode = 'alphabetical' | 'auto';

export const PAGES_MODES: PagesMode[] = ['alphabetical', 'auto'];

export function isPagesMode(value: string): value is PagesMode {
	return (PAGES_MODES as string[]).includes(value);
}

export interface ResolveInputsOptions {
	pagesMode: PagesMode;
	/** Directory under which extracted video frames are written. */
	framesRootDir: string;
	video?: Partial<VideoFrameSelectionOptions>;
	onVideo?: (videoFile: string, frameCount: number) => void;
}

/**
 * Normalizes the ordered CLI inputs (image files, folders, videos) into a
 * single sequential list of page images. Page order follows input order; a
 * folder contributes its images in natural sort order, and a video contributes
 * its selected frames in timestamp order.
 */
export async function resolveInputs(
	inputs: string[],
	options: ResolveInputsOptions,
): Promise<PageSource[]> {
	const sources: Omit<PageSource, 'index'>[] = [];

	for (const input of inputs) {
		const resolved = path.resolve(input);
		const stat = await fs.stat(resolved).catch(() => null);
		if (!stat) throw new Error(`Input not found: ${input}`);

		if (stat.isDirectory()) {
			const images = await listFolderImages(resolved);
			if (images.length === 0) {
				throw new Error(`No supported images in folder: ${input}`);
			}
			const folderName = path.basename(resolved);
			for (const img of images) {
				sources.push({
					imagePath: img.path,
					mimeType: img.mimeType,
					type: 'image',
					origin: `${folderName}/${img.fileName}`,
				});
			}
			continue;
		}

		if (isImageFile(resolved)) {
			sources.push({
				imagePath: resolved,
				// biome-ignore lint/style/noNonNullAssertion: guarded by isImageFile
				mimeType: imageMimeType(resolved)!,
				type: 'image',
				origin: path.basename(resolved),
			});
			continue;
		}

		if (isVideoFile(resolved)) {
			if (options.pagesMode !== 'auto') {
				throw new Error(
					`Video input "${input}" requires --pages auto (alphabetical mode is images only).`,
				);
			}
			const videoName = path.basename(resolved);
			const framesDir = path.join(
				options.framesRootDir,
				sanitizeSegment(videoName),
			);
			const frames = await extractPagesFromVideo(resolved, framesDir, {
				...DEFAULT_VIDEO_OPTIONS,
				...options.video,
			});
			if (frames.length === 0) {
				throw new Error(`No pages detected in video: ${input}`);
			}
			options.onVideo?.(videoName, frames.length);
			for (const frame of frames) {
				sources.push({
					imagePath: frame.path,
					mimeType: 'image/png',
					type: 'video-frame',
					origin: `${videoName}#t=${frame.time.toFixed(2)}s`,
				});
			}
			continue;
		}

		throw new Error(`Unsupported input type: ${input}`);
	}

	if (sources.length === 0) {
		throw new Error('No pages resolved from the given inputs.');
	}

	return sources.map((source, i) => ({ ...source, index: i + 1 }));
}

function sanitizeSegment(name: string): string {
	return name.replace(/[^a-z0-9-_.]/gi, '-');
}
