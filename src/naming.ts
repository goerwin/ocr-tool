/** Turns an arbitrary label into a safe folder name. */
export function sanitizeName(name: string): string {
	const cleaned = name
		.trim()
		.replace(/[^a-z0-9-_. ]/gi, '')
		.replace(/\s+/g, '-')
		.replace(/^[-.]+|[-.]+$/g, '');
	return cleaned || 'book';
}
