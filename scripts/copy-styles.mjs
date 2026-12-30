// tsc emits only JavaScript and types; ship the stylesheets next to them.
import { cp } from 'node:fs/promises';

await cp('src/editor/styles', 'dist/editor/styles', { recursive: true });
