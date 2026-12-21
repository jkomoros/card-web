//The NDJSON record shape the loom-files card_web connector ingests. Shared by
//every credential path (admin SDK in tools/dump.ts, connector key in
//tools/export/cli.ts) so their output cannot drift: the connector hashes each
//whole record, so a value that renders differently between paths reads as an
//edit to every card.

import {
	Card,
} from '../../shared/types.js';

export type TimestampLike = { toDate(): Date };

export const formatTimestamp = (ts: TimestampLike | null | undefined): string => {
	if (!ts || !ts.toDate) return '';
	return ts.toDate().toISOString();
};

export const TIMESTAMP_FIELDS: ReadonlyArray<keyof Card> = [
	'created',
	'updated',
	'updated_substantive',
	'updated_message',
	'last_tweeted',
];

export const serializeCard = (card: Card): Record<string, unknown> => {
	const out: Record<string, unknown> = { ...(card as unknown as Record<string, unknown>) };
	for (const field of TIMESTAMP_FIELDS) {
		const raw = (card as unknown as Record<string, { toDate?: () => Date } | undefined>)[field as string];
		if (raw && typeof raw.toDate === 'function') {
			out[field as string] = formatTimestamp(raw as TimestampLike);
		} else if (raw === undefined || raw === null) {
			out[field as string] = '';
		}
	}
	return out;
};

//Map of tag ID -> tag "slug" (today the ID itself: the collection URL names
//tags by ID).
export type TagIndex = Map<string, string>;

export type Manifest = {
	_type: 'manifest',
	collection: string,
	project_id: string,
	dumped_at: string,
	card_count: number,
	tag_index: Record<string, string>,
};

export const buildManifest = (collection: string, projectId: string, cardCount: number, tagIndex: TagIndex, now: Date = new Date()): Manifest => ({
	_type: 'manifest',
	collection,
	project_id: projectId,
	dumped_at: now.toISOString(),
	card_count: cardCount,
	tag_index: Object.fromEntries(tagIndex),
});

export const cardRecord = (card: Card): Record<string, unknown> => ({ _type: 'card', ...serializeCard(card) });
