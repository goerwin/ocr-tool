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

async function main(): Promise<void> {
	const program = new Command();

	program
		.name('ocr-tool')
		.description(
			'Convert photographed book pages (images) into Markdown.\n\n' +
				'Inputs are read in the order given; folders expand in natural filename\n' +
				'order. With --pages auto, pages are ordered by the page number detected\n' +
				'on each photo, so you can add more photos later and they slot into place.\n' +
				'Output is written to <out>/<name>/ with book.md and manifest.json.',
		)
		.argument('<inputs...>', 'image files and/or folders of images')
		.option(
			'-e, --engine <engine>',
			`OCR engine to use (${ENGINE_NAMES.join(' | ')})`,
			'gemini',
		)
		.requiredOption(
			'-p, --pages <mode>',
			`page ordering mode (${PAGES_MODES.join(' | ')})`,
		)
		.requiredOption('-o, --out <dir>', 'output root folder')
		.option('-c, --concurrency <n>', 'pages processed in parallel', '3')
		.option(
			'-n, --name <name>',
			'book folder name (defaults to first input name)',
		)
		.option('-t, --title <title>', 'book title for the front-matter')
		.option('--model <name>', 'override the Gemini model')
		.option('--force', 'ignore cached pages and rebuild from scratch', false)
		.parse(process.argv);

	const inputs = program.args;
	const opts = program.opts<{
		engine: string;
		pages: string;
		concurrency: string;
		out: string;
		name?: string;
		title?: string;
		model?: string;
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

	const bookName = sanitizeName(
		opts.name ?? baseNameNoExt(inputs[0] ?? 'book'),
	);
	const outputDir = path.join(path.resolve(opts.out), bookName);
	const title = opts.title ?? titleCase(bookName);

	const engine = createEngine({
		engine: opts.engine,
		gemini: geminiConfig(opts.model),
	});

	console.log(`Engine:  ${opts.engine}`);
	console.log(`Pages:   ${opts.pages}`);
	console.log(`Output:  ${outputDir}\n`);

	const pages = await resolveInputs(inputs);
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
		accumulate: opts.pages === 'auto' && !opts.force,
		onProgress: (done, total, origin, cached) => {
			console.log(
				`[${done}/${total}] ${cached ? 'cached  ' : 'ocr     '} ${origin}`,
			);
		},
		onReplace: ({ printedPageNumber, oldSource, newSource }) => {
			console.log(
				`Replaced page ${printedPageNumber} (${oldSource} -> ${newSource})`,
			);
		},
	});

	console.log(
		`\nDone. ${result.okCount}/${result.pageCount} page(s) ok` +
			(result.failedCount ? `, ${result.failedCount} failed` : '') +
			(result.addedCount ? `, ${result.addedCount} added` : '') +
			(result.replacedCount ? `, ${result.replacedCount} replaced` : '') +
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
