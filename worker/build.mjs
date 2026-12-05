import {readFile, mkdir, writeFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import path from 'node:path';

const root = path.dirname(fileURLToPath(import.meta.url));
const prompt = await readFile(path.join(root, 'coach-prompt.mjs'), 'utf8');
const worker = await readFile(path.join(root, 'worker.mjs'), 'utf8');
const importLine = "import { SYSTEM_PROMPT, FIRST_QUESTION } from './coach-prompt.mjs';";
if (!worker.includes(importLine)) throw new Error('Prompt import not found; build stopped.');
// The prompt is public source code. Runtime API keys are never read by this build.
const combined = prompt + '\n' + worker.replace(importLine, '').replace('export {FIRST_QUESTION};', '');
await mkdir(path.join(root, 'dist'), {recursive: true});
await writeFile(path.join(root, 'dist', 'worker.mjs'), combined);
console.log('Built dist/worker.mjs (server code; no runtime secrets bundled).');
