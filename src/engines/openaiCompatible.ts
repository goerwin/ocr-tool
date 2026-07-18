import type { OcrEngine, PageInput, PageTranscription } from '../types.ts';
import { PAGE_PROMPT, parseTranscription } from './pagePrompt.ts';

export interface OpenAiCompatibleEngineOptions {
	/** Base URL of the OpenAI-compatible API, e.g. http://localhost:11434/v1 */
	baseUrl: string;
	model: string;
	/** Optional bearer token; many local servers do not require one. */
	apiKey?: string;
	/** Number of retries on transient/5xx errors. */
	maxRetries?: number;
}

/**
 * Talks to any OpenAI-compatible chat-completions endpoint that accepts image
 * inputs (Ollama, vLLM, LM Studio, llama.cpp server, OpenAI, OpenRouter, ...).
 * The image is sent inline as a base64 data URL.
 */
export class OpenAiCompatibleEngine implements OcrEngine {
	readonly name = 'openai';
	readonly supportsFigures = true;
	private readonly url: string;
	private readonly model: string;
	private readonly apiKey?: string;
	private readonly maxRetries: number;

	constructor(opts: OpenAiCompatibleEngineOptions) {
		this.url = `${opts.baseUrl.replace(/\/+$/, '')}/chat/completions`;
		this.model = opts.model;
		this.apiKey = opts.apiKey;
		this.maxRetries = opts.maxRetries ?? 3;
	}

	async transcribePage(input: PageInput): Promise<PageTranscription> {
		const dataUrl = `data:${input.mimeType};base64,${input.imageBytes.toString('base64')}`;
		const body = {
			model: this.model,
			temperature: 0,
			messages: [
				{
					role: 'user',
					content: [
						{ type: 'text', text: PAGE_PROMPT },
						{ type: 'image_url', image_url: { url: dataUrl } },
					],
				},
			],
			response_format: { type: 'json_object' },
		};

		const headers: Record<string, string> = {
			'content-type': 'application/json',
		};
		if (this.apiKey) headers.authorization = `Bearer ${this.apiKey}`;

		let lastErr: unknown;
		for (let attempt = 0; attempt <= this.maxRetries; attempt++) {
			try {
				const res = await fetch(this.url, {
					method: 'POST',
					headers,
					body: JSON.stringify(body),
				});
				if (!res.ok) {
					const detail = await res.text().catch(() => '');
					throw new Error(
						`HTTP ${res.status} ${res.statusText} ${detail}`.trim(),
					);
				}
				const json = (await res.json()) as {
					choices?: { message?: { content?: string } }[];
				};
				const content = json.choices?.[0]?.message?.content;
				if (!content) throw new Error('Empty response from model');
				return parseTranscription(content);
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
			`OCR failed for page ${input.pageNumber}: ${errMessage(lastErr)}`,
		);
	}
}

function isRetryable(err: unknown): boolean {
	const msg = errMessage(err).toLowerCase();
	return (
		msg.includes('429') ||
		msg.includes('500') ||
		msg.includes('502') ||
		msg.includes('503') ||
		msg.includes('unavailable') ||
		msg.includes('overloaded') ||
		msg.includes('timeout') ||
		msg.includes('fetch failed') ||
		msg.includes('econnrefused')
	);
}

function errMessage(err: unknown): string {
	if (err instanceof Error) return err.message;
	return String(err);
}

function sleep(ms: number): Promise<void> {
	return new Promise((resolve) => setTimeout(resolve, ms));
}
