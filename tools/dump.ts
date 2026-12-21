import * as fs from 'fs';
import * as path from 'path';
import * as process from 'process';

import { JSDOM } from 'jsdom';

import { overrideDocument } from '../shared/document.js';

import {
	UnsupportedFiltersError,
	parseCollectionFilters,
} from './export/collection.js';

import {
	buildManifest,
	cardRecord,
} from './export/serialize.js';

import {
	downloadAdminImages,
	fetchAdminCards,
	fetchAdminTagIndex,
	initAdminFirebase,
	selectAdminMode,
} from './export/admin.js';

const dom = new JSDOM('');
overrideDocument(dom.window.document);

interface CLIArgs {
	output: string;
	imagesDir: string;
	collection: string;
	dev: boolean;
	prod: boolean;
}

const parseArgs = (): CLIArgs => {
	const args = process.argv.slice(2);
	const result: CLIArgs = {
		output: '',
		imagesDir: '',
		collection: '',
		dev: false,
		prod: false,
	};

	for (let i = 0; i < args.length; i++) {
		const arg = args[i];
		if (arg === '--output' && i + 1 < args.length) {
			result.output = args[++i];
		} else if (arg === '--images-dir' && i + 1 < args.length) {
			result.imagesDir = args[++i];
		} else if (arg === '--collection' && i + 1 < args.length) {
			result.collection = args[++i];
		} else if (arg === '--dev') {
			result.dev = true;
		} else if (arg === '--prod') {
			result.prod = true;
		}
	}

	if (!result.output || !result.imagesDir || !result.collection) {
		console.error(`Usage: npx tsx tools/dump.ts --output <file.ndjson> --images-dir <dir> --collection <url> [--dev|--prod]

Dump every card in the given collection to NDJSON. Each line is a JSON record:
the first line is a manifest (collection, project, dumped_at, tag index); each
subsequent line is one card, with raw HTML body/commentary and timestamps
serialized as ISO 8601 strings. Image binaries are downloaded into
<images-dir>/<card-id>/<filename> (idempotent — existing files are skipped).

Consumed by the loom-files card_web connector for SQLite ingest. Read-only;
unlike mount, this never writes back to Firestore.`);
		process.exit(1);
	}

	if (result.dev && result.prod) {
		console.error('Error: --dev and --prod cannot both be set.');
		process.exit(1);
	}

	return result;
};

const main = async () => {
	const args = parseArgs();
	const mode = await selectAdminMode(args);

	const projectId = mode.firebase.projectId;
	if (!projectId) throw new Error('No projectId configured for selected mode');
	const storageBucket = mode.firebase.storageBucket || `${projectId}.appspot.com`;
	const { db, storage } = initAdminFirebase(projectId, storageBucket);

	console.error(`Project: ${projectId}`);
	console.error(`Collection: ${args.collection}`);
	console.error(`Output: ${args.output}`);
	console.error(`Images: ${args.imagesDir}`);

	const tagIndex = await fetchAdminTagIndex(db);
	const validTagSlugs = new Set<string>([...tagIndex.values()]);
	let parsed;
	try {
		parsed = parseCollectionFilters(args.collection, validTagSlugs);
	} catch (err) {
		if (!(err instanceof UnsupportedFiltersError)) throw err;
		for (const line of err.message.split('\n')) console.error(line);
		process.exit(1);
	}
	const cards = await fetchAdminCards(db, parsed, tagIndex);
	console.error(`Fetched ${cards.length} cards.`);

	fs.mkdirSync(path.dirname(path.resolve(args.output)), { recursive: true });
	fs.mkdirSync(args.imagesDir, { recursive: true });

	const stream = fs.createWriteStream(args.output, { encoding: 'utf-8' });
	const writeLine = (obj: unknown): Promise<void> =>
		new Promise((resolve, reject) => {
			stream.write(JSON.stringify(obj) + '\n', (err) => err ? reject(err) : resolve());
		});

	await writeLine(buildManifest(args.collection, projectId, cards.length, tagIndex));

	let imagesDownloaded = 0;
	for (const card of cards) {
		await writeLine(cardRecord(card));
		imagesDownloaded += await downloadAdminImages(card, args.imagesDir, storage);
	}

	await new Promise<void>((resolve, reject) =>
		stream.end((err?: Error | null) => err ? reject(err) : resolve()));

	console.error(`Wrote ${cards.length} cards to ${args.output}`);
	if (imagesDownloaded > 0) {
		console.error(`Downloaded ${imagesDownloaded} new image(s) to ${args.imagesDir}`);
	}
};

main().catch(err => {
	console.error(err);
	process.exit(1);
});
