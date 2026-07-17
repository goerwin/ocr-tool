import assert from 'node:assert/strict';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import {
	isImageFile,
	isVideoFile,
	listFolderImages,
	naturalCompare,
} from './images.ts';

test('classifies image and video extensions', () => {
	assert.equal(isImageFile('a.PNG'), true);
	assert.equal(isImageFile('a.jpeg'), true);
	assert.equal(isImageFile('a.txt'), false);
	assert.equal(isVideoFile('clip.MP4'), true);
	assert.equal(isVideoFile('clip.mov'), true);
	assert.equal(isVideoFile('a.png'), false);
});

test('naturalCompare orders numbers naturally', () => {
	const sorted = ['10.jpg', '2.jpg', '1.jpg'].sort(naturalCompare);
	assert.deepEqual(sorted, ['1.jpg', '2.jpg', '10.jpg']);
});

test('listFolderImages returns sorted images and ignores other entries', async () => {
	const dir = await mkdtemp(path.join(tmpdir(), 'ocr-images-'));
	try {
		for (const name of ['10.jpg', '2.jpg', '1.jpg', 'notes.txt']) {
			await writeFile(path.join(dir, name), '');
		}
		await mkdir(path.join(dir, 'sub'));

		const images = await listFolderImages(dir);
		assert.deepEqual(
			images.map((i) => i.fileName),
			['1.jpg', '2.jpg', '10.jpg'],
		);
		assert.equal(images[0].mimeType, 'image/jpeg');
	} finally {
		await rm(dir, { recursive: true, force: true });
	}
});
