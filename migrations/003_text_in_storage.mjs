/** The text moves to the file storage (S3 or a folder). The database keeps only its path. */
import { randomUUID } from 'node:crypto';

const TABLES = {
  documents: 'select id, owner_id, id as document_id, snapshot::text as text from documents',
  document_versions: `select v.id, d.owner_id, v.document_id, v.snapshot::text as text
    from document_versions v join documents d on d.id = v.document_id`,
};

/** `getStorage` is called only when there is something to move, so that a new database needs no settings for it. */
export async function up(client, getStorage) {
  for (const [table, select] of Object.entries(TABLES)) {
    await client.query(`alter table ${table} add column text_path text`);
    const { rows } = await client.query(select);
    for (const { id, owner_id, document_id, text } of rows) {
      const path = `documents/${owner_id}/${document_id}/text/${randomUUID()}.json`;
      await moveText(getStorage(), path, text);
      await client.query(`update ${table} set text_path = $2 where id = $1`, [id, path]);
    }
    await client.query(`alter table ${table} alter column text_path set not null, drop column snapshot`);
  }
}

/** Reads the file back, because the text in the database goes away. */
async function moveText(storage, path, text) {
  await storage.put(path, Buffer.from(text), 'application/json');
  if (Buffer.from(await storage.get(path)).toString() !== text) throw new Error(`${path} was not stored correctly.`);
}
