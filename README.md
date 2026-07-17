# ocr-tool

Convert a folder of photographed book pages into a single Markdown file. Each
page is transcribed verbatim (headings, lists, tables, footnotes/citations),
figures are cropped from the photos and embedded, and paragraphs are stitched
across page breaks.

## Quick start

Requires `Node` 26. Runs as native ESM TypeScript, no build step.

```bash
npm install
cp .env.example .env   # add a free key from https://aistudio.google.com/apikey
npm start -- /path/to/my-book
```

Pass the folder of page photos (read in alphabetical order). Output is written
inside it, under `result/<book-name>/`:

```
/path/to/my-book/
  01.jpg
  02.jpg
  result/
    my-book/
      book.md       # the assembled book
      images/       # cropped figures referenced by book.md
```

Re-running is safe; the `result/` folder is ignored on subsequent runs.

## Options

```bash
npm start -- <photos> --name my-book        # output folder name (default: folder name)
npm start -- <photos> --concurrency 5       # pages transcribed in parallel
npm start -- <photos> --page-markers        # insert <!-- page N --> comments
npm start -- <photos> --model gemini-2.5-pro
```

## Notes

- Default engine is Google Gemini (free tier). The free tier is rate-limited, so
  keep `--concurrency` low for large books. The backend is pluggable behind a
  `VisionProvider` interface (`src/providers/`), so other engines (OpenAI,
  Anthropic, offline Tesseract) can be added without touching the pipeline.
- Figure cropping uses [`sharp`](https://sharp.pixelplumbing.com/); paragraph
  stitching merges hyphenated word splits across pages.
