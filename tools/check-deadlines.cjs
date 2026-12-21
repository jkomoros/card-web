/*eslint-env node*/

//Dated forcing functions, enforced where refusing actually helps: BEFORE A
//DEPLOY.
//
//This started life as a throwing test inside `npm test`, which meant the
//deadline hard-failed the suite for whoever happened to merge after that date —
//over a change of theirs that had nothing to do with it. A deadline that breaks
//a stranger's build lands on whoever is nearest rather than whoever can act,
//and the usual response is to delete it.
//
//Deploying rules that are still staged-open is the real hazard, so that is what
//this blocks. `npm test` still WARNS in the three weeks beforehand, so the
//reminder stays visible without being destructive.
//
//To extend a deadline: change the date HERE, in the same commit that records
//why. That is the intended escape hatch, not a workaround.

const DEADLINES = [
	//RETIRED 2026-08-15: the staged inbound-reference `updated` carve-out was
	//tightened ahead of cutover (owner decision, 2026-08-13 amendment) — the
	//rules now REQUIRE the bump, the two staged tests assert failure, and the
	//runbook's cutover checklist carries the close-and-reopen step instead of
	//a Phase 6 deadline. The harness stays for whatever earns a deadline next.
];

//The Cloud Functions Node runtime is a deadline nobody wrote down: Node 20 was
//decommissioned on 2026-10-30 and nothing in the repo noticed until every
//functions deploy, DEV and PROD, failed (#713). So the runtime the functions
//declare is checked here too, against Google's schedule (copied from
//firebase-tools' lib/deploy/functions/runtimes/supported/types.js; see
//https://cloud.google.com/functions/docs/runtime-support). Deploys are refused
//from the runtime's DEPRECATION date, six months before decommission, when it
//still deploys and the upgrade is routine rather than an outage. A runtime
//missing from this table refuses too: bumping engines.node means adding its
//row, from the same schedule, in the same commit.
const FUNCTIONS_RUNTIME_DEPRECATION = {
	'20': '2026-04-30',
	'22': '2027-04-30',
	'24': '2028-04-30',
};

const functionsRuntime = String(require('../functions/package.json').engines.node);
const runtimeDeprecation = FUNCTIONS_RUNTIME_DEPRECATION[functionsRuntime];
if (!runtimeDeprecation) {
	console.error(`\n[deadline] functions/package.json engines.node is "${functionsRuntime}", which has no deprecation date in tools/check-deadlines.cjs.`);
	console.error(`           Add it from https://cloud.google.com/functions/docs/runtime-support.\n`);
	process.exit(1);
}
DEADLINES.push({
	date: runtimeDeprecation,
	what: `Cloud Functions runtime Node.js ${functionsRuntime} is deprecated from ${runtimeDeprecation} and decommissioned about six months later, after which no functions deploy works (#713).`,
	then: 'Bump functions/package.json engines.node to a newer GA runtime, deploy all functions to DEV and exercise them, and add its row to FUNCTIONS_RUNTIME_DEPRECATION.',
});

const WARN_WINDOW_DAYS = 21;

let blocked = false;
const now = Date.now();

for (const deadline of DEADLINES) {
	const at = Date.parse(deadline.date);
	const daysLeft = Math.ceil((at - now) / (24 * 60 * 60 * 1000));
	if (now >= at) {
		blocked = true;
		console.error(`\n[deadline] PAST DUE by ${Math.abs(daysLeft)} day(s): ${deadline.what}`);
		console.error(`           ${deadline.then}`);
		console.error(`           Or extend the date in tools/check-deadlines.cjs, in the commit that says why.\n`);
		continue;
	}
	if (daysLeft <= WARN_WINDOW_DAYS) {
		console.warn(`\n[deadline] ${daysLeft} day(s) left: ${deadline.what}`);
		console.warn(`           ${deadline.then}\n`);
	}
}

if (blocked) process.exit(1);
