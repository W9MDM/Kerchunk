// Runs vitest (`npm test`). Arguments pass straight through.
//
// On Windows a terminal opened on "c:\..." (VS Code does this) makes Node load
// vitest from c:/ while Vite resolves the tests' `import 'vitest'` to C:/, so two
// copies load and every suite fails with "Cannot read properties of undefined
// (reading 'config')". Loading vitest through an upper-case drive path keeps it to
// one copy. Elsewhere this is a plain `vitest`.
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url)).replace(/^[a-z]:/, (d) => d.toUpperCase());
const entry = join(root, 'node_modules', 'vitest', 'vitest.mjs');
process.chdir(root);
process.argv = [process.argv[0], entry, ...process.argv.slice(2)];
await import(pathToFileURL(entry).href);
