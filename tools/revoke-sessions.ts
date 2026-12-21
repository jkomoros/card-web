import * as process from 'process';

import { initializeApp, applicationDefault } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';

import {
	selectAdminMode,
} from './export/admin.js';

//Revokes every refresh token a user holds: signs them out everywhere, and
//kills every card-web connector key they minted (card-web-export exchanges
//its refresh token afresh on every run, so its next run exits 3). Their
//already-issued ID tokens stay valid until they expire, within the hour.

interface CLIArgs {
	uid: string;
	dev: boolean;
	prod: boolean;
}

const parseArgs = (): CLIArgs => {
	const args = process.argv.slice(2);
	const result: CLIArgs = { uid: '', dev: false, prod: false };
	for (let i = 0; i < args.length; i++) {
		const arg = args[i];
		if (arg === '--uid' && i + 1 < args.length) result.uid = args[++i];
		else if (arg === '--dev') result.dev = true;
		else if (arg === '--prod') result.prod = true;
		else {
			console.error(`Unknown argument: ${arg}`);
			process.exit(1);
		}
	}
	if (!result.uid) {
		console.error(`Usage: npx tsx tools/revoke-sessions.ts --uid <uid> (--dev|--prod)

Revokes every refresh token the user holds: signs them out of card-web on
every device within the hour, and stops every connector key they minted
(the export tool fails on its next run with "key no longer works"). They
can sign in again, and mint a new key, at any time.

One of --dev or --prod is required.`);
		process.exit(1);
	}
	if (result.dev === result.prod) {
		//Destructive: never fall back to whatever `firebase use` selects.
		console.error('Error: pass exactly one of --dev or --prod.');
		process.exit(1);
	}
	return result;
};

const main = async () => {
	const args = parseArgs();
	const mode = await selectAdminMode(args);
	const projectId = mode.firebase.projectId;
	if (!projectId) throw new Error('No projectId configured for selected mode');
	const auth = getAuth(initializeApp({ credential: applicationDefault(), projectId }));
	console.error(`Project: ${projectId}`);
	const user = await auth.getUser(args.uid);
	await auth.revokeRefreshTokens(args.uid);
	const after = await auth.getUser(args.uid);
	console.error(`Revoked all sessions and connector keys of ${user.uid}${user.email ? ` (${user.email})` : ''}; tokens issued before ${after.tokensValidAfterTime} no longer refresh.`);
};

main().catch(err => {
	console.error(err.message || err);
	process.exit(1);
});
