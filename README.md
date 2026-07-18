# ocr-tool

Convert photographed book pages - **images and/or videos** - into a single
Markdown file. Each page is transcribed verbatim; with the Gemini engine,
figures are cropped from the photos and embedded and paragraphs are stitched
across page breaks. Output includes YAML front-matter, per-page anchors, and a
manifest so pages can be edited or retried later.

## Quick start

Requires `Node` 26 (runs `.ts` directly, no build step).

```bash
npm install
cp .env.example .env   # only needed for --engine gemini; add a free key from https://aistudio.google.com/apikey
./src/cli.ts <inputs...> --engine <tesseract|gemini> --pages <alphabetical|auto> --out <dir>
```

Optionally run `npm link` once to get an `ocr-tool` command available anywhere.

Inputs are image files, folders of images, and/or videos, read **in the order
you pass them**. A folder expands in natural filename order; a video expands
into automatically selected frames (one per page). Example - photos are pages
3-4 and a video covers pages 5-7:

```bash
./src/cli.ts page3.jpg page4.jpg pages5-7.mp4 --engine tesseract --pages auto --out result
```

Output is written to `<out>/<name>/`:

```
<out>/
  my-book/
    book.md        # assembled book with front-matter + page anchors
    manifest.json  # per-page source, hash, status (powers resume/retries)
    images/        # cropped figures (Gemini engine only)
    frames/        # frames extracted from videos
```

## Required flags

- `--engine tesseract` - local, offline, free; **text only** (no figure
  cropping, page-flow inferred heuristically). No API key needed.
- `--engine gemini` - cloud; best quality, crops/embeds figures, understands
  citations and reading flow. Needs `GEMINI_API_KEY` (~$1 per 300-page book).
- `--pages alphabetical` - images only, each file is one page, natural sort.
- `--pages auto` - required for video; extracts and selects one clean frame per
  page. Images each become one page.
- `--out <dir>` - output root folder. The book is written to `<out>/<name>/`.

## Options

```bash
--lang eng+spa          # Tesseract language(s)
--concurrency 5         # pages processed in parallel
--name <name>           # book folder name (default: first input name)
--title "Book Title"    # front-matter title
--model gemini-3.5-flash  # override the Gemini model
--video-fps 3           # frames sampled per second from videos
--force                 # ignore cached pages and reprocess everything
```

## Resume and retries

Each run writes `manifest.json` with every page's source, content hash, and
status. On a re-run, pages whose image bytes are unchanged are reused from cache
(so an interrupted 300-page job continues where it left off). Use `--force` to
reprocess everything.

## Notes

- The engine is pluggable behind an `OcrEngine` interface (`src/engines/`), so
  other backends can be added without touching the pipeline.
- Video handling uses a bundled `ffmpeg` (`ffmpeg-static`); frame sharpness and
  deduplication use [`sharp`](https://sharp.pixelplumbing.com/). Tesseract OCR
  runs via `tesseract.js` (downloads its language data once, then works offline).
