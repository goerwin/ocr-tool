import { GoogleGenAI, Type } from "@google/genai";
import { z } from "zod";
import type { PageInput, PageTranscription, VisionProvider } from "../types.ts";

const PAGE_PROMPT = `You are transcribing ONE photographed page of a printed book into GitHub-Flavored Markdown.

Rules:
- Transcribe the text VERBATIM in natural reading order. Do NOT translate, summarize, correct, or paraphrase.
- Preserve structure using Markdown: headings (#, ##), paragraphs, bullet/numbered lists, block quotes (>), tables, and emphasis (*italic*, **bold**).
- Footnotes and citations MUST be preserved. Use Markdown footnote syntax: a reference like text[^1] in the body and the note as [^1]: ... at the end of the page.
- Do NOT include running headers, running footers, or the page number in the "markdown" field. If a page number is printed, report it in "printedPageNumber" instead.
- For every figure, illustration, diagram, chart, or photo, insert a line containing ONLY the placeholder {{FIGURE:<id>}} at the exact spot it appears in the reading flow, where <id> is a short unique id like "fig-1", "fig-2". Add each figure to the "figures" array with a TIGHT bounding box.
  - box is [ymin, xmin, ymax, xmax] using integer coordinates normalized to 0-1000 relative to the whole image.
  - If a caption is printed near the figure, put it in "caption" AND keep it in the markdown right after the placeholder.
- Set "continuesFromPrevious" to true if the first line begins mid-sentence or mid-paragraph (i.e. it is the continuation of text from the previous page).
- Set "continuesOnNext" to true if the last line is cut off / ends mid-sentence and clearly continues on the next page.
- Do NOT wrap the whole output in code fences. If the page is blank, return an empty "markdown" string and empty "figures".`;

const figureSchema = z.object({
  id: z.string(),
  box: z.tuple([z.number(), z.number(), z.number(), z.number()]),
  caption: z.string().optional(),
});

const transcriptionSchema = z.object({
  markdown: z.string(),
  figures: z.array(figureSchema).default([]),
  continuesFromPrevious: z.boolean().default(false),
  continuesOnNext: z.boolean().default(false),
  printedPageNumber: z.number().optional(),
});

const responseSchema = {
  type: Type.OBJECT,
  properties: {
    markdown: { type: Type.STRING },
    figures: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          id: { type: Type.STRING },
          box: {
            type: Type.ARRAY,
            items: { type: Type.NUMBER },
            minItems: "4",
            maxItems: "4",
          },
          caption: { type: Type.STRING },
        },
        required: ["id", "box"],
        propertyOrdering: ["id", "box", "caption"],
      },
    },
    continuesFromPrevious: { type: Type.BOOLEAN },
    continuesOnNext: { type: Type.BOOLEAN },
    printedPageNumber: { type: Type.NUMBER },
  },
  required: ["markdown", "figures", "continuesFromPrevious", "continuesOnNext"],
  propertyOrdering: [
    "markdown",
    "figures",
    "continuesFromPrevious",
    "continuesOnNext",
    "printedPageNumber",
  ],
} as const;

export interface GeminiProviderOptions {
  apiKey: string;
  model: string;
  /** Number of retries on transient/5xx errors. */
  maxRetries?: number;
}

export class GeminiProvider implements VisionProvider {
  readonly name = "gemini";
  private readonly ai: GoogleGenAI;
  private readonly model: string;
  private readonly maxRetries: number;

  constructor(opts: GeminiProviderOptions) {
    this.ai = new GoogleGenAI({ apiKey: opts.apiKey });
    this.model = opts.model;
    this.maxRetries = opts.maxRetries ?? 3;
  }

  async transcribePage(input: PageInput): Promise<PageTranscription> {
    const contents = [
      {
        role: "user",
        parts: [
          {
            inlineData: {
              mimeType: input.mimeType,
              data: input.imageBytes.toString("base64"),
            },
          },
          { text: PAGE_PROMPT },
        ],
      },
    ];

    let lastErr: unknown;
    for (let attempt = 0; attempt <= this.maxRetries; attempt++) {
      try {
        const response = await this.ai.models.generateContent({
          model: this.model,
          contents,
          config: {
            temperature: 0,
            responseMimeType: "application/json",
            responseSchema,
          },
        });

        const raw = response.text;
        if (!raw) throw new Error("Empty response from Gemini");
        return transcriptionSchema.parse(JSON.parse(raw));
      } catch (err) {
        lastErr = err;
        if (attempt < this.maxRetries && isRetryable(err)) {
          await sleep(1000 * 2 ** attempt);
          continue;
        }
        break;
      }
    }
    throw new Error(
      `Gemini transcription failed for page ${input.pageNumber}: ${errMessage(lastErr)}`
    );
  }
}

function isRetryable(err: unknown): boolean {
  const msg = errMessage(err).toLowerCase();
  return (
    msg.includes("429") ||
    msg.includes("500") ||
    msg.includes("503") ||
    msg.includes("unavailable") ||
    msg.includes("overloaded") ||
    msg.includes("timeout")
  );
}

function errMessage(err: unknown): string {
  if (err instanceof Error) return err.message;
  return String(err);
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
