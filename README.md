# ocr-tool

Convert photographed book pages into a single Markdown file using a vision LLM.
Each page is transcribed verbatim, figures are cropped from the photos and
embedded, and paragraphs are stitched across page breaks. Output includes YAML
front-matter, per-page anchors, and a manifest for editing or retrying pages
later.

Works with **Gemini** or any **OpenAI-compatible** endpoint, including local
LLMs (Ollama, vLLM, LM Studio, llama.cpp) and hosted APIs (OpenAI, OpenRouter).

## Quick start

Requires `Node` 26 (runs `.ts` directly, no build step).

```bash
npm install
./src/cli.ts <inputs...> --out <dir> --title "<book title>" --api-key <key>
```

Optionally run `npm link` once to get an `ocr-tool` command available anywhere.

Inputs are image files and folders of images, read **in the order you pass
them** (folders expand in natural filename order). Each photo is expected to be a
**single book page**, so name/take your photos in reading order.

```bash
./src/cli.ts page3.jpg page4.jpg photos/ --out result --title "My Book"
```

Output is written to `<out>/<name>/`, where `<name>` defaults to a sanitized
`--title` (override with `--name`):

```
<out>/
  my-book/
    book.md        # assembled book with front-matter + page anchors
    manifest.json  # per-page source, hash, status (powers resume/retries)
    images/        # cropped figures
```

If instead you photograph the book open (one photo = two facing pages), see
[Two-page spreads](#two-page-spreads).

## Engines

Select with `--engine` (default `gemini`). Keys and endpoints are passed as CLI
flags.

### Gemini (default)

```bash
./src/cli.ts photos/ --out result --title "My Book" --api-key <key>
# Get a free key at https://aistudio.google.com/apikey
```

### OpenAI-compatible (local or hosted LLMs)

Point `--base-url` at any OpenAI-compatible `/v1` endpoint and pass the model
name. `--api-key` is optional (most local servers don't need one).

```bash
# Local Ollama running qwen2.5-vl
./src/cli.ts photos/ --out result --title "My Book" \
  --engine openai --base-url http://localhost:11434/v1 --model qwen2.5vl:7b

# Hosted OpenAI-compatible API
./src/cli.ts photos/ --out result --title "My Book" \
  --engine openai --base-url https://api.openai.com/v1 --model gpt-4o-mini --api-key <key>
```

The server must accept image inputs and JSON output (`response_format:
json_object`). Figure detection is attempted; models that don't return bounding
boxes simply yield text-only pages.

## Two-page spreads

If you photograph the book open (one photo = two facing pages), pass `--spread`.
Each photo is split down the middle into a left and right page before OCR, so
every page is sent at full resolution and the rest of the pipeline treats them as
ordinary sequential pages.

```bash
./src/cli.ts photos/ --out result --title "My Book" --spread
```

The cut is a single straight line at the center. If the spine is off-center,
nudge it with `--spread-offset <percent>` (default `0`): `1` moves it 1% right,
`-1` moves it 1% left. The generated half-images go to `<out>/<name>/pages/`.

To preview the cuts without running OCR, use the standalone `ocr-split` command
(installed alongside `ocr-tool`, or run `./src/splitCli.ts`):

```bash
./src/splitCli.ts photos/ --out split-preview --offset 1
```

## Flags

The first three are required; the rest are optional.

```bash
--out <dir>               # output root; the book is written to <out>/<name>/
--title <title>           # book title for the front-matter
--api-key <key>           # API key for gemini (not required for openai)
--engine <gemini|openai>  # optional: OCR engine (default: gemini)
--base-url <url>          # optional: OpenAI-compatible base URL (required for --engine openai)
--model <name>            # optional: model name (default: gemini-flash-latest for gemini)
--concurrency <n>         # optional: pages processed in parallel (default: 3)
--name <name>             # optional: book folder name (default: sanitized --title)
--spread                  # optional: split each photo (a two-page spread) into left/right pages
--spread-offset <percent> # optional: move the cut sideways from center: 1 = 1% right, -1 = 1% left (default: 0)
--force                   # optional: ignore cached pages and reprocess everything
```

## Resume and retries

Each run writes `manifest.json` with every page's source, content hash, and
status. On a re-run, pages whose image bytes are unchanged are reused from cache
(so an interrupted 300-page job continues where it left off). Use `--force` to
reprocess everything.

## Local LLM servers

To run a local LLM server, install `llama.cpp`, download
[OvisOCR2-GGUF](https://huggingface.co/Abiray/OvisOCR2-GGUF) and its
[mmproj-F32.gguf](https://huggingface.co/Abiray/OvisOCR2-GGUF#multimodal-projectors-mmproj),
then run:

```sh
llama-server -m ./OvisOCR2-BF16.gguf --mmproj ./mmproj-F32.gguf --port 8080
```

## Notes

- The engine is pluggable behind an `OcrEngine` interface (`src/engines/`), so
  other backends can be added without touching the pipeline.
- Figure cropping uses [`sharp`](https://sharp.pixelplumbing.com/).
