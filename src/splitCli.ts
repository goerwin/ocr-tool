#!/usr/bin/env node
import path from 'node:path';
import { Command } from 'commander';
import { resolveInputs } from './inputs/resolveInputs.ts';
import {
	DEFAULT_SPREAD_OVERLAP,
	parseOverlap,
	splitSpreads,
} from './inputs/splitSpreads.ts';

async function main(): Promise<void> {
	const program = new Command();

	program
		.name('ocr-split')
		.description(
			'Split two-page spread photos into separate left/right page images.\n\n' +
				'Use this to preview how spreads will be cut before running ocr-tool\n' +
				'with --spread. Inputs are read in the order given; folders expand in\n' +
				'natural filename order. Each photo becomes a left and a right image.',
		)
		.argument('<inputs...>', 'image files and/or folders of images')
		.requiredOption(
			'-o, --out <dir>',
			'output folder for the split page images',
		)
		.option(
			'--overlap <fraction>',
			'fraction of width each half keeps past the center',
			String(DEFAULT_SPREAD_OVERLAP),
		)
		.parse(process.argv);

	const inputs = program.args;
	const opts = program.opts<{ out: string; overlap: string }>();
	const overlap = parseOverlap(opts.overlap);
	const outDir = path.resolve(opts.out);

	const pages = await resolveInputs(inputs);
	const split = await splitSpreads(pages, outDir, overlap);

	console.log(`Split ${pages.length} spread(s) into ${split.length} page(s).`);
	console.log(`Output:  ${outDir}\n`);
	for (const p of split) {
		console.log(`  ${p.origin}  ->  ${path.basename(p.imagePath)}`);
	}
}

main().catch((err) => {
	console.error(`\nError: ${err instanceof Error ? err.message : String(err)}`);
	process.exitCode = 1;
});
