import assert from 'node:assert/strict';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { resolveInputs } from './resolveInputs.ts';

test('resolves folders and files into a sequential page list in input order', async () => {
	const root = await mkdtemp(path.join(tmpdir(), 'ocr-resolve-'));
	try {
		const folder = path.join(root, 'photos');
		await mkdir(folder);
		await writeFile(path.join(folder, '1.jpg'), '');
		await writeFile(path.join(folder, '2.jpg'), '');
		const loose = path.join(root, 'cover.png');
		await writeFile(loose, '');

		// Pass the loose image first, then the folder: order must be preserved.
		const pages = await resolveInputs([loose, folder], {
			pagesMode: 'alphabetical',
			framesRootDir: path.join(root, 'frames'),
		});

		assert.deepEqual(
			pages.map((p) => [p.index, p.origin]),
			[
				[1, 'cover.png'],
				[2, 'photos/1.jpg'],
				[3, 'photos/2.jpg'],
			],
		);
	} finally {
		await rm(root, { recursive: true, force: true });
	}
});

test('rejects video inputs unless --pages auto', async () => {
	const root = await mkdtemp(path.join(tmpdir(), 'ocr-resolve-vid-'));
	try {
		const video = path.join(root, 'clip.mp4');
		await writeFile(video, '');
		await assert.rejects(
			resolveInputs([video], {
				pagesMode: 'alphabetical',
				framesRootDir: path.join(root, 'frames'),
			}),
			/requires --pages auto/,
		);
	} finally {
		await rm(root, { recursive: true, force: true });
	}
});

test('throws when an input does not exist', async () => {
	await assert.rejects(
		resolveInputs(['/no/such/path-xyz.jpg'], {
			pagesMode: 'auto',
			framesRootDir: '/tmp/ocr-frames-xyz',
		}),
		/Input not found/,
	);
});
