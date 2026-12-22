//Entry point for card-web-export (bundled by `npm run build:export`).
import { run } from './cli.js';

const argv = process.argv.slice(2);
run(argv, { env: process.env }).then(code => {
	process.exitCode = code;
	//A login that timed out while its verification hangs would otherwise
	//linger until that request's own retries give up; its outcome is
	//already decided and reported, and nothing it does after is wanted.
	if (argv[0] === 'login') process.exit(code);
}, err => {
	console.error(err);
	process.exitCode = 1;
});
