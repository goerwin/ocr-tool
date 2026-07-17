# ocr-tool

Convert a folder of photographed book pages into a single, clean Markdown file.

It uses a vision model to transcribe each page verbatim, preserves structure
(headings, lists, tables, footnotes/citations), crops figures out of the photos
and embeds them, and stitches pages together so paragraphs that span a page
break flow correctly.

## How it works

1. Reads images from the folder you pass, sorted alphabetically (`1.jpg`, `2.jpg`, ... `10.jpg`).
2. Sends each page to a vision model, which returns:
   - Markdown for the page (footnotes/citations preserved),
   - bounding boxes for any figures/illustrations,
   - flags for whether the page starts or ends mid-paragraph.
3. Crops each figure from the source photo with [`sharp`](https://sharp.pixelplumbing.com/)
   and embeds it in the Markdown.
4. Joins all pages into `book.md`, merging paragraphs across page breaks
   (including hyphenated word splits).

The vision backend is pluggable (see `src/providers/`). The default is Google
Gemini, which has a free tier.

## Setup

Requires Node 26 (see `.nvmrc`; run `nvm use`). The tool is authored as native
ESM with `.ts` import extensions and runs directly on Node's built-in
TypeScript type stripping, so there is no build step. [`tsx`](https://github.com/privatenumber/tsx)
is used only for `npm run dev` (watch mode).

```bash
nvm use          # or install Node 26
npm install
cp .env.example .env
# then edit .env and paste a free key from https://aistudio.google.com/apikey
```

## Usage

Pass the folder that contains your page photos (named so they sort in reading
order):

```bash
npm start -- /path/to/my-book
```

Output is written inside that folder, under `result/<book-name>/` (the book
name defaults to the folder's name):

```
/path/to/my-book/
  01.jpg
  02.jpg
  ...
  result/
    my-book/
      book.md       # the assembled book
      images/       # cropped figures referenced by book.md
```

### Options

```bash
# name the output book folder explicitly -> result/<name>/
npm start -- /path/to/photos --name my-book

# transcribe more pages in parallel (mind free-tier rate limits)
npm start -- /path/to/photos --concurrency 5

# add <!-- page N --> comments at page boundaries
npm start -- /path/to/photos --page-markers

# override the model
npm start -- /path/to/photos --model gemini-2.5-pro
```

## Notes on the "free" engine

The default is Gemini via a free Google AI Studio key. The free tier has
per-minute and per-day request limits, so for large books keep `--concurrency`
low. Because the backend is abstracted behind a `VisionProvider` interface, we
can add other engines (OpenAI, Anthropic, or fully offline Tesseract) later
without changing the pipeline.

## Project layout

```
src/
  index.ts            CLI entry point
  config.ts           env/config loading
  types.ts            shared types + VisionProvider interface
  providers/
    index.ts          provider factory
    gemini.ts         Gemini vision backend
  pipeline/
    loadImages.ts     find + alphabetically sort page images
    processBook.ts    orchestration
    cropFigures.ts    crop figures out of photos
    assemble.ts       stitch pages into one document
```

The output folder (`result/`) lives inside the photos folder and is ignored
when re-running, so it is safe to run the tool repeatedly.
