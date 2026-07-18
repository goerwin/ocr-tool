import { z } from 'zod';
import type { PageTranscription } from '../types.ts';

export const PAGE_PROMPT = `You are transcribing ONE photographed page of a printed book into GitHub-Flavored Markdown.

Respond with ONLY a single JSON object (no prose, no code fences) with these keys:
- "markdown": string - the transcription.
- "figures": array - detected figures (see below); use [] if none.
- "continuesFromPrevious": boolean.
- "continuesOnNext": boolean.

Rules:
- Transcribe the text VERBATIM in natural reading order. Do NOT translate, summarize, correct, or paraphrase.
- Preserve structure using Markdown: headings (#, ##), paragraphs, bullet/numbered lists, block quotes (>), tables, and emphasis (*italic*, **bold**).
- Footnotes and citations MUST be preserved. Use Markdown footnote syntax: a reference like text[^1] in the body and the note as [^1]: ... at the end of the page.
- Do NOT include running headers, running footers, or the printed page number in "markdown".
- For every figure, illustration, diagram, chart, or photo, insert a line containing ONLY the placeholder {{FIGURE:<id>}} at the exact spot it appears in the reading flow, where <id> is a short unique id like "fig-1", "fig-2". Add each figure to the "figures" array with a TIGHT bounding box.
  - box is [ymin, xmin, ymax, xmax] using integer coordinates normalized to 0-1000 relative to the whole image.
  - If a caption is printed near the figure, put it in "caption" AND keep it in the markdown right after the placeholder.
- Set "continuesFromPrevious" to true if the first line begins mid-sentence or mid-paragraph (i.e. it is the continuation of text from the previous page).
- Set "continuesOnNext" to true if the last line is cut off / ends mid-sentence and clearly continues on the next page.
- If the page is blank, return an empty "markdown" string and empty "figures".`;

export const figureSchema = z.object({
	id: z.string(),
	box: z.tuple([z.number(), z.number(), z.number(), z.number()]),
	caption: z.string().optional(),
});

export const transcriptionSchema = z.object({
	markdown: z.string(),
	figures: z.array(figureSchema).default([]),
	continuesFromPrevious: z.boolean().default(false),
	continuesOnNext: z.boolean().default(false),
});

/**
 * Parses a model's raw JSON response into a {@link PageTranscription}. Tolerates
 * responses wrapped in ```json code fences or padded with surrounding prose by
 * extracting the outermost JSON object.
 */
export function parseTranscription(raw: string): PageTranscription {
	const json = extractJsonObject(raw);
	if (!json) throw new Error('No JSON object found in model response');
	return transcriptionSchema.parse(JSON.parse(json));
}

function extractJsonObject(raw: string): string | null {
	const withoutFences = raw
		.replace(/```(?:json)?/gi, '')
		.replace(/```/g, '')
		.trim();
	const start = withoutFences.indexOf('{');
	const end = withoutFences.lastIndexOf('}');
	if (start === -1 || end === -1 || end <= start) return null;
	return withoutFences.slice(start, end + 1);
}
