# ocr-tool

Convert photographed book pages into a single Markdown file using a vision LLM
(Gemini). Each page is transcribed verbatim; figures are cropped from the photos
and embedded, and paragraphs are stitched across page breaks. Output includes
YAML front-matter, per-page anchors, and a manifest so pages can be edited,
retried, or added to later.

## Quick start

Requires `Node` 26 (runs `.ts` directly, no build step).

```bash
npm install
cp .env.example .env   # add a free key from https://aistudio.google.com/apikey
./src/cli.ts <inputs...> --pages <alphabetical|auto> --out <dir>
```

Optionally run `npm link` once to get an `ocr-tool` command available anywhere.

Inputs are image files and folders of images, read **in the order you pass
them**. A folder expands in natural filename order.

```bash
./src/cli.ts page3.jpg page4.jpg photos/ --pages auto --out result
```

Output is written to `<out>/<name>/`:

```
<out>/
  my-book/
    book.md        # assembled book with front-matter + page anchors
    manifest.json  # per-page source, hash, status, page number (powers resume + accumulation)
    images/        # cropped figures
```

## Required flags

- `--pages alphabetical` - each file is one page, ordered by input order and
  natural filename sort. Each run rebuilds the book from the inputs you pass.
- `--pages auto` - order pages by the **page number detected on each photo**,
  and **accumulate** across runs: add some photos now and more later, and each
  new photo slots into place by its page number (see below). Pages with no
  detected number are placed right after the numbered page that preceded them in
  the same batch.
- `--out <dir>` - output root folder. The book is written to `<out>/<name>/`.

Transcription runs on Gemini, so a `GEMINI_API_KEY` is required (~$1 per
300-page book).

## Adding pages later (auto mode)

In `--pages auto`, the manifest is the persistent set of pages for a book. On a
later run pointing at the same `--out`/`--name`, new photos are merged in:

- A photo whose detected page number matches an existing page **replaces** it
  (handy for retaking a blurry shot); the replacement is logged.
- Photos with identical bytes to an existing page are skipped as already present.
- Everything else is inserted in page-number order.

Use `--force` to ignore the existing manifest and rebuild from scratch.

## Options

```bash
--engine gemini         # OCR engine (default: gemini)
--concurrency 5         # pages processed in parallel
--name <name>           # book folder name (default: first input name)
--title "Book Title"    # front-matter title
--model gemini-3.5-flash  # override the Gemini model
--force                 # ignore cached pages and rebuild from scratch
```

## Resume and retries

Each run writes `manifest.json` with every page's source, content hash, detected
page number, and status. On a re-run, pages whose image bytes are unchanged are
reused from cache (so an interrupted 300-page job continues where it left off).
Use `--force` to reprocess everything.

## Notes

- The engine is pluggable behind an `OcrEngine` interface (`src/engines/`), so
  other vision-LLM backends can be added without touching the pipeline.
- Figure cropping uses [`sharp`](https://sharp.pixelplumbing.com/).
