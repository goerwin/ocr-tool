#!/usr/bin/env node
import path from 'node:path';
import { Command } from 'commander';
import { loadConfig } from './config.ts';
import { createEngine, ENGINE_NAMES, isEngineName } from './engines/index.ts';
import {
	isPagesMode,
	PAGES_MODES,
	resolveInputs,
} from './inputs/resolveInputs.ts';
import { sanitizeName } from './naming.ts';
import { processBook } from './pipeline/processBook.ts';

const DEFAULT_OUT_ROOT = 'result';

async function main(): Promise<void> {
	const program = new Command();

	program
		.name('ocr-tool')
		.description(
			'Convert photographed book pages (images and/or videos) into Markdown.\n\n' +
				'Inputs are read in the order given; folders expand in natural filename\n' +
				'order and videos expand into selected frames. Output is written to\n' +
				'<out>/<name>/ with book.md, manifest.json, and an images/ folder.',
		)
		.argument('<inputs...>', 'image files, folders of images, and/or videos')
		.requiredOption(
			'-e, --engine <engine>',
			`OCR engine to use (${ENGINE_NAMES.join(' | ')})`,
		)
		.requiredOption(
			'-p, --pages <mode>',
			`page detection mode (${PAGES_MODES.join(' | ')})`,
		)
		.option(
			'-l, --lang <lang>',
			'Tesseract language(s), e.g. eng or eng+spa',
			'eng',
		)
		.option('-c, --concurrency <n>', 'pages processed in parallel', '3')
		.option('-o, --out <dir>', 'output root folder', DEFAULT_OUT_ROOT)
		.option(
			'-n, --name <name>',
			'book folder name (defaults to first input name)',
		)
		.option('-t, --title <title>', 'book title for the front-matter')
		.option('--model <name>', 'override the Gemini model')
		.option('--video-fps <n>', 'frames sampled per second from videos', '3')
		.option('--force', 'ignore cached pages and reprocess everything', false)
		.parse(process.argv);

	const inputs = program.args;
	const opts = program.opts<{
		engine: string;
		pages: string;
		lang: string;
		concurrency: string;
		out: string;
		name?: string;
		title?: string;
		model?: string;
		videoFps: string;
		force: boolean;
	}>();

	if (!isEngineName(opts.engine)) {
		throw new Error(
			`Invalid --engine "${opts.engine}". Expected one of: ${ENGINE_NAMES.join(', ')}`,
		);
	}
	if (!isPagesMode(opts.pages)) {
		throw new Error(
			`Invalid --pages "${opts.pages}". Expected one of: ${PAGES_MODES.join(', ')}`,
		);
	}

	const concurrency = parsePositiveInt(opts.concurrency, '--concurrency');
	const videoFps = parsePositiveInt(opts.videoFps, '--video-fps');

	const bookName = sanitizeName(
		opts.name ?? baseNameNoExt(inputs[0] ?? 'book'),
	);
	const outputDir = path.join(path.resolve(opts.out), bookName);
	const title = opts.title ?? titleCase(bookName);

	const engine = createEngine({
		engine: opts.engine,
		concurrency,
		gemini: opts.engine === 'gemini' ? geminiConfig(opts.model) : undefined,
		tesseract: { lang: opts.lang },
	});

	console.log(`Engine:  ${opts.engine}`);
	console.log(`Pages:   ${opts.pages}`);
	console.log(`Output:  ${outputDir}\n`);

	const pages = await resolveInputs(inputs, {
		pagesMode: opts.pages,
		framesRootDir: path.join(outputDir, 'frames'),
		video: { fps: videoFps },
		onVideo: (file, count) => {
			console.log(`Extracted ${count} page(s) from video ${file}`);
		},
	});
	console.log(`Resolved ${pages.length} page(s).\n`);

	const result = await processBook({
		pages,
		engine,
		outputDir,
		title,
		pagesMode: opts.pages,
		sources: inputs.map((input) => path.basename(path.resolve(input))),
		concurrency,
		reuseCache: !opts.force,
		onProgress: (done, total, origin, cached) => {
			console.log(
				`[${done}/${total}] ${cached ? 'cached  ' : 'ocr     '} ${origin}`,
			);
		},
	});

	console.log(
		`\nDone. ${result.okCount}/${result.pageCount} page(s) ok` +
			(result.failedCount ? `, ${result.failedCount} failed` : '') +
			(result.reusedCount ? `, ${result.reusedCount} reused` : '') +
			(result.figureCount ? `, ${result.figureCount} figure(s)` : '') +
			`.\nBook:     ${result.markdownPath}\nManifest: ${result.manifestPath}`,
	);
}

function geminiConfig(modelOverride?: string): {
	apiKey: string;
	model: string;
} {
	const config = loadConfig();
	return {
		apiKey: config.geminiApiKey,
		model: modelOverride ?? config.geminiModel,
	};
}

function parsePositiveInt(value: string, flag: string): number {
	const n = Number.parseInt(value, 10);
	if (!Number.isFinite(n) || n < 1) {
		throw new Error(`Invalid ${flag}: ${value}`);
	}
	return n;
}

function baseNameNoExt(input: string): string {
	return path.basename(input, path.extname(input));
}

function titleCase(name: string): string {
	return name
		.replace(/[-_]+/g, ' ')
		.trim()
		.replace(/\b\w/g, (c) => c.toUpperCase());
}

main().catch((err) => {
	console.error(`\nError: ${err instanceof Error ? err.message : String(err)}`);
	process.exitCode = 1;
});
