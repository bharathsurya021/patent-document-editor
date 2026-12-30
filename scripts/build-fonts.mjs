/**
 * Writes the fonts for PDF export as JSON modules, one per style, so that any
 * bundler can load them on demand. Does nothing when they are up to date.
 * With `--licenses <dir>`, copies the font licences there instead.
 */
import { existsSync } from 'node:fs';
import { copyFile, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const FAMILIES = ['Arimo', 'Tinos', 'Carlito', 'Caladea', 'Gelasio', 'Cousine'];
const STYLES = {
  regular: '400Regular',
  bold: '700Bold',
  italic: '400Regular_Italic',
  'bold-italic': '700Bold_Italic',
};
const out = fileURLToPath(new URL('../src/editor/export/pdf/font-data/', import.meta.url));
const require = createRequire(import.meta.url);

const sources = FAMILIES.map((family) => {
  const id = family.toLowerCase();
  return { family, id, root: dirname(require.resolve(`@expo-google-fonts/${id}/package.json`)) };
});

async function copyLicenses(target) {
  await mkdir(target, { recursive: true });
  for (const { id, root } of sources) await copyFile(join(root, 'LICENSE_FONT'), join(target, `${id}-LICENSE.txt`));
}

async function build() {
  const versions = {};
  for (const { id, root } of sources) {
    versions[id] = JSON.parse(await readFile(join(root, 'package.json'), 'utf8')).version;
  }
  const stamp = JSON.stringify(versions);
  const stampFile = join(out, '.versions');
  const files = sources.flatMap(({ family, id, root }) =>
    Object.entries(STYLES).map(([style, folder]) => ({
      from: join(root, folder, `${family}_${folder}.ttf`),
      to: join(out, `${id}-${style}.json`),
    })),
  );
  const isCurrent = existsSync(stampFile) && (await readFile(stampFile, 'utf8')) === stamp;
  if (isCurrent && files.every(({ to }) => existsSync(to))) return;

  await rm(stampFile, { force: true });
  await mkdir(out, { recursive: true });
  for (const { from, to } of files) {
    await writeFile(to, JSON.stringify({ data: (await readFile(from)).toString('base64') }));
  }
  await copyLicenses(out);
  // Last, so that an interrupted run is repeated.
  await writeFile(stampFile, stamp);
}

const at = process.argv.indexOf('--licenses');
if (at === -1) await build();
else await copyLicenses(process.argv[at + 1]);
