import { GoogleGenAI, Type } from '@google/genai';
import type { OcrEngine, PageInput, PageTranscription } from '../types.ts';
import { PAGE_PROMPT, transcriptionSchema } from './pagePrompt.ts';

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
						minItems: '4',
						maxItems: '4',
					},
					caption: { type: Type.STRING },
				},
				required: ['id', 'box'],
				propertyOrdering: ['id', 'box', 'caption'],
			},
		},
		continuesFromPrevious: { type: Type.BOOLEAN },
		continuesOnNext: { type: Type.BOOLEAN },
	},
	required: ['markdown', 'figures', 'continuesFromPrevious', 'continuesOnNext'],
	propertyOrdering: [
		'markdown',
		'figures',
		'continuesFromPrevious',
		'continuesOnNext',
	],
} as const;

export interface GeminiEngineOptions {
	apiKey: string;
	model: string;
	/** Number of retries on transient/5xx errors. */
	maxRetries?: number;
}

export class GeminiEngine implements OcrEngine {
	readonly name = 'gemini';
	readonly supportsFigures = true;
	private readonly ai: GoogleGenAI;
	private readonly model: string;
	private readonly maxRetries: number;

	constructor(opts: GeminiEngineOptions) {
		this.ai = new GoogleGenAI({ apiKey: opts.apiKey });
		this.model = opts.model;
		this.maxRetries = opts.maxRetries ?? 3;
	}

	async transcribePage(input: PageInput): Promise<PageTranscription> {
		const contents = [
			{
				role: 'user',
				parts: [
					{
						inlineData: {
							mimeType: input.mimeType,
							data: input.imageBytes.toString('base64'),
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
						// Disable "thinking" - OCR/transcription does not need it and
						// it roughly doubles latency per page.
						thinkingConfig: { thinkingBudget: 0 },
						responseMimeType: 'application/json',
						responseSchema,
					},
				});

				const raw = response.text;
				if (!raw) throw new Error('Empty response from Gemini');
				return transcriptionSchema.parse(JSON.parse(raw));
			} catch (err) {
				lastErr = err;
				if (attempt < this.maxRetries && isRetryable(err)) {
					await sleep(1000 * 2 ** attempt);
				} else {
					break;
				}
			}
		}
		throw new Error(
			`Gemini transcription failed for page ${input.pageNumber}: ${errMessage(lastErr)}`,
		);
	}
}

function isRetryable(err: unknown): boolean {
	const msg = errMessage(err).toLowerCase();
	return (
		msg.includes('429') ||
		msg.includes('500') ||
		msg.includes('503') ||
		msg.includes('unavailable') ||
		msg.includes('overloaded') ||
		msg.includes('timeout')
	);
}

function errMessage(err: unknown): string {
	if (err instanceof Error) return err.message;
	return String(err);
}

function sleep(ms: number): Promise<void> {
	return new Promise((resolve) => setTimeout(resolve, ms));
}
