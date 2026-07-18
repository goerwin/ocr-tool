#!/usr/bin/env node
import path from 'node:path';
import { Command } from 'commander';
import { resolveInputs } from './inputs/resolveInputs.ts';
import {
	DEFAULT_SPREAD_OFFSET,
	parseOffset,
	splitSpreads,
} from './inputs/splitSpreads.ts';

async function main(): Promise<void> {
	const program = new Command();

	program
		.name('ocr-split')
		.description(
			'Cut two-page spread photos into separate left and right page images.\n\n' +
				'Each input photo (a photo of an open book showing two pages) becomes\n' +
				'two images: a left page and a right page. Use this to preview the cut\n' +
				'before running ocr-tool with --spread.\n\n' +
				'Inputs are processed in the order given; a folder expands to its\n' +
				'images in natural filename order.',
		)
		.argument('<inputs...>', 'spread photos, or folders of spread photos')
		.requiredOption('-o, --out <dir>', 'folder to write the page images into')
		.option(
			'--offset <percent>',
			'move the cut sideways from the center: 1 = 1% right, -1 = 1% left',
			String(DEFAULT_SPREAD_OFFSET),
		)
		.parse(process.argv);

	const inputs = program.args;
	const opts = program.opts<{ out: string; offset: string }>();
	const offset = parseOffset(opts.offset);
	const outDir = path.resolve(opts.out);

	const pages = await resolveInputs(inputs);
	const split = await splitSpreads(pages, outDir, offset);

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
