import { promises as fs } from 'node:fs';
import path from 'node:path';
import type { PageSource } from '../types.ts';
import { imageMimeType, isImageFile, listFolderImages } from './images.ts';

export type PagesMode = 'alphabetical' | 'auto';

export const PAGES_MODES: PagesMode[] = ['alphabetical', 'auto'];

export function isPagesMode(value: string): value is PagesMode {
	return (PAGES_MODES as string[]).includes(value);
}

/**
 * Normalizes the ordered CLI inputs (image files and folders of images) into a
 * single sequential list of page images. Page order follows input order; a
 * folder contributes its images in natural sort order.
 */
export async function resolveInputs(inputs: string[]): Promise<PageSource[]> {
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

		throw new Error(`Unsupported input type: ${input}`);
	}

	if (sources.length === 0) {
		throw new Error('No pages resolved from the given inputs.');
	}

	return sources.map((source, i) => ({ ...source, index: i + 1 }));
}
