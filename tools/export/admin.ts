//The admin credential path: firebase-admin with application-default
//credentials, reading everything (rules do not apply). Used by tools/dump.ts.
//Behaviour is dump.ts's, unchanged: one un-paged query, first tag filter
//server-side, the rest client-side.

import * as fs from 'fs';
import * as path from 'path';

import { initializeApp, applicationDefault } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import { getStorage } from 'firebase-admin/storage';

import {
	devProdConfig,
	selectedProjectID,
} from '../util.js';

import {
	CARDS_COLLECTION,
	TAGS_COLLECTION,
} from '../../shared/collection-constants.js';

import {
	Card,
} from '../../shared/types.js';

import {
	ParsedCollection,
	filterByAdditionalTags,
	tagIDForSlug,
} from './collection.js';

import {
	TagIndex,
} from './serialize.js';

import {
	imageFilename,
} from './markdown.js';

//The dev or prod firebase config for an admin tool: --dev / --prod if given,
//else whichever matches `firebase use`. Shared by dump.ts and
//revoke-sessions.ts.
export const selectAdminMode = async (flags: { dev: boolean, prod: boolean }) => {
	const { prod, dev } = devProdConfig();
	if (flags.dev) return dev;
	if (flags.prod) return prod;
	const projectId = await selectedProjectID();
	if (dev.firebase.projectId === projectId) return dev;
	if (prod.firebase.projectId === projectId) return prod;
	throw new Error(`Neither dev nor prod project matches firebase use: ${projectId}`);
};

export const initAdminFirebase = (projectId: string, storageBucket: string) => {
	const app = initializeApp({
		credential: applicationDefault(),
		projectId,
		storageBucket,
	});
	const db = getFirestore(app);
	const storage = getStorage(app);
	return { db, storage };
};

export const fetchAdminTagIndex = async (db: FirebaseFirestore.Firestore): Promise<TagIndex> => {
	const snapshot = await db.collection(TAGS_COLLECTION).get();
	const index: TagIndex = new Map();
	for (const doc of snapshot.docs) {
		index.set(doc.id, doc.id);
	}
	return index;
};

export const fetchAdminCards = async (
	db: FirebaseFirestore.Firestore,
	parsed: ParsedCollection,
	tagIndex: TagIndex,
): Promise<Card[]> => {
	let q: FirebaseFirestore.Query = db.collection(CARDS_COLLECTION);

	if (parsed.publishedFilter === 'published') q = q.where('published', '==', true);
	else if (parsed.publishedFilter === 'unpublished') q = q.where('published', '==', false);

	if (parsed.typeFilter) q = q.where('card_type', '==', parsed.typeFilter);

	if (parsed.tagFilters.length > 0) {
		const slug = parsed.tagFilters[0];
		const tagId = tagIDForSlug(slug, tagIndex);
		if (tagId) q = q.where('tags', 'array-contains', tagId);
		else console.warn(`Could not find tag ID for slug: ${slug}`);
	}

	const snapshot = await q.get();
	const cards = snapshot.docs.map(doc => ({ ...doc.data(), id: doc.id } as Card));

	return filterByAdditionalTags(cards, parsed, tagIndex);
};

export const downloadAdminImages = async (
	card: Card,
	imagesRoot: string,
	storageBucket: ReturnType<typeof getStorage>,
): Promise<number> => {
	if (!card.images || card.images.length === 0) return 0;
	const imgDir = path.join(imagesRoot, card.id);
	fs.mkdirSync(imgDir, { recursive: true });
	let downloaded = 0;
	for (const img of card.images) {
		const filename = imageFilename(img);
		const destPath = path.join(imgDir, filename);
		if (fs.existsSync(destPath)) continue;
		try {
			if (img.uploadPath) {
				const bucket = storageBucket.bucket();
				const file = bucket.file(img.uploadPath);
				const [contents] = await file.download();
				fs.writeFileSync(destPath, contents);
				downloaded++;
			} else if (img.src) {
				const response = await fetch(img.src);
				if (response.ok) {
					const buffer = Buffer.from(await response.arrayBuffer());
					fs.writeFileSync(destPath, buffer);
					downloaded++;
				} else {
					console.warn(`  WARN: image ${img.src}: HTTP ${response.status}`);
				}
			}
		} catch (err) {
			console.warn(`  WARN: ${card.id}/${filename}: ${err}`);
		}
	}
	return downloaded;
};
