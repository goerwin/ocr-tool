import assert from 'node:assert/strict';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { loadImages } from './loadImages.ts';

test('sorts images naturally and ignores non-images and subdirectories', async () => {
	const dir = await mkdtemp(path.join(tmpdir(), 'ocr-tool-load-'));
	try {
		for (const name of ['10.jpg', '2.jpg', '1.jpg', 'notes.txt']) {
			await writeFile(path.join(dir, name), '');
		}
		await mkdir(path.join(dir, 'result'));
		await writeFile(path.join(dir, 'result', '99.jpg'), '');

		const images = await loadImages(dir);

		assert.deepEqual(
			images.map((i) => i.fileName),
			['1.jpg', '2.jpg', '10.jpg'],
		);
		assert.equal(images[0].mimeType, 'image/jpeg');
	} finally {
		await rm(dir, { recursive: true, force: true });
	}
});

test('throws when the directory has no supported images', async () => {
	const dir = await mkdtemp(path.join(tmpdir(), 'ocr-tool-empty-'));
	try {
		await writeFile(path.join(dir, 'readme.md'), '');
		await assert.rejects(loadImages(dir), /No supported images/);
	} finally {
		await rm(dir, { recursive: true, force: true });
	}
});

test('throws when the directory does not exist', async () => {
	await assert.rejects(
		loadImages(path.join(tmpdir(), 'ocr-tool-does-not-exist-xyz')),
		/Photos directory not found/,
	);
});
