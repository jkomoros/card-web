//Entry point for card-web-export (bundled by `npm run build:export`).
import { run } from './cli.js';

run(process.argv.slice(2), { env: process.env }).then(code => {
	process.exitCode = code;
}, err => {
	console.error(err);
	process.exitCode = 1;
});
