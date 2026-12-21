//Output writers for card-web-export. Both are safe to point at a folder
//another program is reading: NDJSON is replaced atomically, markdown files
//are rewritten only when their content changed.

import * as fs from 'fs';
import * as path from 'path';

import {
	Card,
} from '../../shared/types.js';

import {
	Manifest,
	TagIndex,
	cardRecord,
} from './serialize.js';

import {
	createTurndownService,
	generateMarkdown,
} from './markdown.js';

//Writes via a temp file in the same directory and a rename, so a reader never
//sees a half-written file. `mode` applies to the new file.
export const writeFileAtomic = (filePath: string, contents: string, mode?: number): void => {
	const dir = path.dirname(path.resolve(filePath));
	fs.mkdirSync(dir, { recursive: true });
	const tmp = path.join(dir, `.${path.basename(filePath)}.${process.pid}.tmp`);
	fs.writeFileSync(tmp, contents, mode === undefined ? undefined : { mode });
	if (mode !== undefined) fs.chmodSync(tmp, mode);
	fs.renameSync(tmp, filePath);
};

export const ndjsonText = (manifest: Manifest, cards: Card[]): string => {
	const lines = [JSON.stringify(manifest)];
	for (const card of cards) lines.push(JSON.stringify(cardRecord(card)));
	return lines.join('\n') + '\n';
};

export const writeNdjson = (filePath: string, manifest: Manifest, cards: Card[]): void => {
	writeFileAtomic(filePath, ndjsonText(manifest, cards));
};

//The same subdirectory `npm run mount` keeps card files in, so a folder from
//either tool has the same shape.
export const MARKDOWN_CARDS_DIR = 'cards';

export interface MarkdownWriteResult {
	written: number;
	unchanged: number;
	deleted: number;
}

//Writes <dir>/cards/<id>.md for every card, skipping files whose content is
//already right, and deletes any other <id>.md in that subdirectory (cards
//that left the collection). Nothing outside <dir>/cards is touched.
export const writeMarkdownDir = (dir: string, cards: Card[], tagIndex: TagIndex): MarkdownWriteResult => {
	const cardsDir = path.join(dir, MARKDOWN_CARDS_DIR);
	fs.mkdirSync(cardsDir, { recursive: true });
	const td = createTurndownService();
	const result: MarkdownWriteResult = { written: 0, unchanged: 0, deleted: 0 };
	const keep = new Set<string>();
	for (const card of cards) {
		const fileName = card.id + '.md';
		keep.add(fileName);
		const filePath = path.join(cardsDir, fileName);
		const markdown = generateMarkdown(card, tagIndex, td);
		let existing: string | null = null;
		try {
			existing = fs.readFileSync(filePath, 'utf-8');
		} catch {
			existing = null;
		}
		if (existing === markdown) {
			result.unchanged++;
			continue;
		}
		writeFileAtomic(filePath, markdown);
		result.written++;
	}
	for (const entry of fs.readdirSync(cardsDir)) {
		if (!entry.endsWith('.md') || keep.has(entry)) continue;
		const filePath = path.join(cardsDir, entry);
		if (!fs.lstatSync(filePath).isFile()) continue;
		fs.unlinkSync(filePath);
		result.deleted++;
	}
	return result;
};
