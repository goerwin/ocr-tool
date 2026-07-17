#!/usr/bin/env node
import path from "node:path";
import { Command } from "commander";
import { loadConfig } from "./config.ts";
import { processBook } from "./pipeline/processBook.ts";
import { createProvider } from "./providers/index.ts";

const RESULT_ROOT = "result";

async function main(): Promise<void> {
  const program = new Command();

  program
    .name("ocr-tool")
    .description(
      "Convert photographed book pages into Markdown.\n\n" +
        "Pass a folder of page photos (read in alphabetical order). Output is\n" +
        "written to <photos>/result/<book-name>/ with book.md and an images/ folder."
    )
    .argument("<photos>", "folder containing the page photos")
    .option(
      "-n, --name <name>",
      "book folder name under result/ (defaults to the photos folder name)"
    )
    .option("-c, --concurrency <n>", "pages transcribed in parallel", "3")
    .option("--page-markers", "insert HTML page-boundary comments", false)
    .option("--model <name>", "override the Gemini model")
    .parse(process.argv);

  const [photosArg] = program.args;
  const opts = program.opts<{
    name?: string;
    concurrency: string;
    pageMarkers: boolean;
    model?: string;
  }>();

  const config = loadConfig();
  if (opts.model) config.geminiModel = opts.model;

  const photosDir = path.resolve(photosArg);
  const bookName = sanitizeName(opts.name ?? path.basename(photosDir));
  const outputDir = path.join(photosDir, RESULT_ROOT, bookName);

  const concurrency = Number.parseInt(opts.concurrency, 10);
  if (!Number.isFinite(concurrency) || concurrency < 1) {
    throw new Error(`Invalid --concurrency: ${opts.concurrency}`);
  }

  const provider = createProvider("gemini", config);

  console.log(`Reading photos from: ${photosDir}`);
  console.log(`Writing book to:     ${outputDir}`);
  console.log(`Provider: ${provider.name} (${config.geminiModel})\n`);

  const result = await processBook({
    photosDir,
    outputDir,
    provider,
    concurrency,
    pageMarkers: opts.pageMarkers,
    onProgress: (done, total, fileName) => {
      console.log(`[${done}/${total}] transcribed ${fileName}`);
    },
  });

  console.log(
    `\nDone. ${result.pageCount} page(s), ${result.figureCount} figure(s) extracted` +
      (result.skippedFigures ? `, ${result.skippedFigures} skipped` : "") +
      `.\nBook: ${result.markdownPath}`
  );
}

/** Turns an arbitrary label into a safe folder name. */
function sanitizeName(name: string): string {
  const cleaned = name
    .trim()
    .replace(/[^a-z0-9-_. ]/gi, "")
    .replace(/\s+/g, "-")
    .replace(/^[-.]+|[-.]+$/g, "");
  return cleaned || "book";
}

main().catch((err) => {
  console.error(`\nError: ${err instanceof Error ? err.message : String(err)}`);
  process.exitCode = 1;
});
