import { promises as fs } from 'node:fs';
import path from 'node:path';

export const IMAGE_MIME_BY_EXT: Record<string, string> = {
	'.png': 'image/png',
	'.jpg': 'image/jpeg',
	'.jpeg': 'image/jpeg',
	'.webp': 'image/webp',
	'.heic': 'image/heic',
	'.heif': 'image/heif',
};

export const VIDEO_EXTS = new Set([
	'.mp4',
	'.mov',
	'.m4v',
	'.avi',
	'.mkv',
	'.webm',
]);

export function imageMimeType(filePath: string): string | undefined {
	return IMAGE_MIME_BY_EXT[path.extname(filePath).toLowerCase()];
}

export function isImageFile(filePath: string): boolean {
	return imageMimeType(filePath) !== undefined;
}

export function isVideoFile(filePath: string): boolean {
	return VIDEO_EXTS.has(path.extname(filePath).toLowerCase());
}

/** Natural, numeric-aware comparison so `2.jpg` sorts before `10.jpg`. */
export function naturalCompare(a: string, b: string): number {
	return a.localeCompare(b, undefined, {
		numeric: true,
		sensitivity: 'base',
	});
}

export interface FolderImage {
	path: string;
	fileName: string;
	mimeType: string;
}

/**
 * Lists supported page images in a directory, sorted by filename using a
 * natural (numeric-aware) order. Non-recursive, so nested folders (like a
 * previous run's output) are ignored.
 */
export async function listFolderImages(dir: string): Promise<FolderImage[]> {
	const entries = await fs.readdir(dir);
	const images = entries
		.filter((name) => isImageFile(name))
		.sort(naturalCompare)
		.map((fileName) => ({
			path: path.join(dir, fileName),
			fileName,
			// biome-ignore lint/style/noNonNullAssertion: filtered by isImageFile
			mimeType: imageMimeType(fileName)!,
		}));
	return images;
}
