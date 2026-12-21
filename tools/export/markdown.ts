//One-way card -> markdown rendering: the file format of `npm run mount`
//(tools/mount.ts) and of card-web-export's --markdown output, so a folder
//written by either reads the same. Factored out of mount.ts verbatim; mount
//still owns the reverse direction (markdownToHTML) and the sync machinery.

import * as path from 'path';

import TurndownService from 'turndown';

import {
	Card,
	ImageInfo,
} from '../../shared/types.js';

import {
	TagIndex,
	formatTimestamp,
} from './serialize.js';

export const cardIsPrioritized = (card: Card): boolean => {
	//Backwards: prioritized === false means IS prioritized
	if (card.auto_todo_overrides && card.auto_todo_overrides.prioritized === false) return true;
	return false;
};

export const createTurndownService = (): TurndownService => {
	const td = new TurndownService({
		headingStyle: 'atx',
		codeBlockStyle: 'fenced',
		emDelimiter: '*',
	});

	//Custom rule for <card-link> elements
	td.addRule('cardLink', {
		filter: (node) => {
			return node.nodeName === 'CARD-LINK';
		},
		replacement: (content, node) => {
			const el = node as HTMLElement;
			const cardId = el.getAttribute('card') || '';
			const href = el.getAttribute('href') || '';
			const text = el.textContent || '';

			if (href) {
				//External link — escape parens in URL to avoid breaking markdown
				const safeHref = href.replace(/\(/g, '%28').replace(/\)/g, '%29');
				return `[${text}](${safeHref})`;
			}

			if (cardId) {
				//Internal card link - use card ID directly for round-trip fidelity
				//Use content (turndown-processed markdown) to preserve inner formatting
				const displayText = content || text;
				if (text === cardId || text === '') {
					return `[[${cardId}]]`;
				}
				return `[[${cardId}|${displayText}]]`;
			}

			return content || text;
		}
	});

	return td;
};

export const generateMarkdown = (
	card: Card,
	tagIndex: TagIndex,
	td: TurndownService
): string => {
	const parts: string[] = [];

	//--- YAML Frontmatter ---
	parts.push('---');
	parts.push(`id: ${card.id}`);
	if (card.name && card.name !== card.id) {
		parts.push(`slug: ${card.name}`);
	}
	if (card.tags && card.tags.length > 0) {
		parts.push('tags:');
		for (const tagId of card.tags) {
			const tagSlug = tagIndex.get(tagId) || tagId;
			parts.push(`  - ${tagSlug}`);
		}
	}
	parts.push(`card_type: ${card.card_type}`);
	parts.push(`created: ${formatTimestamp(card.created)}`);
	parts.push(`updated: ${formatTimestamp(card.updated)}`);
	parts.push(`published: ${card.published}`);
	parts.push(`prioritized: ${cardIsPrioritized(card)}`);
	parts.push('---');
	parts.push('');

	//--- Title ---
	const title = card.title || card.name || card.id;
	parts.push(`# ${title}`);
	parts.push('');

	//--- Images ---
	if (card.images && card.images.length > 0) {
		for (const img of card.images) {
			const filename = imageFilename(img);
			const alt = img.alt || 'image';
			parts.push(`![${alt}](../images/${card.id}/${filename})`);
		}
		parts.push('');
	}

	//--- Body ---
	if (card.body) {
		const bodyMd = td.turndown(card.body);
		if (bodyMd.trim()) {
			parts.push(bodyMd);
			parts.push('');
		}
	}

	//--- Commentary ---
	if (card.commentary) {
		const commentaryMd = td.turndown(card.commentary);
		if (commentaryMd.trim()) {
			parts.push('## Commentary');
			parts.push('');
			parts.push(commentaryMd);
			parts.push('');
		}
	}

	return parts.join('\n');
};

export const imageFilename = (img: ImageInfo): string => {
	if (img.uploadPath) {
		//uploadPath is like "uploads/<uid>/<filename>"
		return path.basename(img.uploadPath);
	}
	if (img.src) {
		//Extract filename from URL
		try {
			const url = new URL(img.src);
			return path.basename(url.pathname) || 'image';
		} catch {
			return 'image';
		}
	}
	return 'image';
};
