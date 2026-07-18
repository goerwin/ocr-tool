#!/usr/bin/env node
import path from 'node:path';
import { Command } from 'commander';
import { createEngine, ENGINE_NAMES, isEngineName } from './engines/index.ts';
import { resolveInputs } from './inputs/resolveInputs.ts';
import {
	DEFAULT_SPREAD_OFFSET,
	parseOffset,
	splitSpreads,
} from './inputs/splitSpreads.ts';
import { sanitizeName } from './naming.ts';
import { processBook } from './pipeline/processBook.ts';
import type { OcrEngine } from './types.ts';

const DEFAULT_GEMINI_MODEL = 'gemini-flash-latest';

async function main(): Promise<void> {
	const program = new Command();

	program
		.name('ocr-tool')
		.description(
			'Convert photographed book pages (images) into Markdown using a vision LLM.\n\n' +
				'Inputs are read in the order given; folders expand in natural filename\n' +
				'order. Each file becomes one page. Output is written to <out>/<name>/\n' +
				'with book.md and manifest.json.',
		)
		.argument('<inputs...>', 'image files and/or folders of images')
		.requiredOption('-o, --out <dir>', 'output root folder')
		.requiredOption('-t, --title <title>', 'book title for the front-matter')
		.option(
			'-e, --engine <engine>',
			`OCR engine to use (${ENGINE_NAMES.join(' | ')})`,
			'gemini',
		)
		.option(
			'--api-key <key>',
			'API key (required for gemini; optional for openai)',
		)
		.option(
			'--base-url <url>',
			'OpenAI-compatible base URL, e.g. http://localhost:11434/v1 (openai engine)',
		)
		.option('--model <name>', 'model name to use')
		.option('-c, --concurrency <n>', 'pages processed in parallel', '3')
		.option(
			'-n, --name <name>',
			'book folder name (defaults to a sanitized --title)',
		)
		.option(
			'--spread',
			'each photo is a two-page spread; split it into left/right pages',
			false,
		)
		.option(
			'--spread-offset <percent>',
			'move the spread cut sideways from the center: 1 = 1% right, -1 = 1% left (with --spread)',
			String(DEFAULT_SPREAD_OFFSET),
		)
		.option('--force', 'ignore cached pages and reprocess everything', false)
		.parse(process.argv);

	const inputs = program.args;
	const opts = program.opts<{
		engine: string;
		concurrency: string;
		out: string;
		title: string;
		name?: string;
		apiKey?: string;
		baseUrl?: string;
		model?: string;
		spread: boolean;
		spreadOffset: string;
		force: boolean;
	}>();

	if (!isEngineName(opts.engine)) {
		throw new Error(
			`Invalid --engine "${opts.engine}". Expected one of: ${ENGINE_NAMES.join(', ')}`,
		);
	}

	const concurrency = parsePositiveInt(opts.concurrency, '--concurrency');

	const title = opts.title;
	const bookName = sanitizeName(opts.name ?? title);
	const outputDir = path.join(path.resolve(opts.out), bookName);

	const engine = buildEngine(opts.engine, opts);

	console.log(`Engine:  ${opts.engine}`);
	console.log(`Output:  ${outputDir}\n`);

	let pages = await resolveInputs(inputs);
	if (opts.spread) {
		const offset = parseOffset(opts.spreadOffset);
		const spreads = pages.length;
		pages = await splitSpreads(pages, path.join(outputDir, 'pages'), offset);
		console.log(`Split ${spreads} spread(s) into ${pages.length} page(s).\n`);
	} else {
		console.log(`Resolved ${pages.length} page(s).\n`);
	}

	const result = await processBook({
		pages,
		engine,
		outputDir,
		title,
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

function buildEngine(
	engineName: 'gemini' | 'openai',
	opts: { apiKey?: string; baseUrl?: string; model?: string },
): OcrEngine {
	if (engineName === 'gemini') {
		if (!opts.apiKey) {
			throw new Error(
				'Gemini requires --api-key (get a free key at https://aistudio.google.com/apikey).',
			);
		}
		const model = opts.model ?? DEFAULT_GEMINI_MODEL;
		return createEngine({
			engine: 'gemini',
			gemini: { apiKey: opts.apiKey, model },
		});
	}

	if (!opts.baseUrl) {
		throw new Error(
			'The openai engine requires --base-url (e.g. http://localhost:11434/v1).',
		);
	}
	if (!opts.model) {
		throw new Error('The openai engine requires --model.');
	}
	return createEngine({
		engine: 'openai',
		openai: { apiKey: opts.apiKey, baseUrl: opts.baseUrl, model: opts.model },
	});
}

function parsePositiveInt(value: string, flag: string): number {
	const n = Number.parseInt(value, 10);
	if (!Number.isFinite(n) || n < 1) {
		throw new Error(`Invalid ${flag}: ${value}`);
	}
	return n;
}

main().catch((err) => {
	console.error(`\nError: ${err instanceof Error ? err.message : String(err)}`);
	process.exitCode = 1;
});
