import { Kysely, PostgresDialect } from 'kysely';
import pg from 'pg';
import { createInterface } from 'node:readline';
import { access, mkdir, open, unlink } from 'node:fs/promises';
import { dirname } from 'node:path';
import { StorageCore } from './dist/cores/storage.core.js';
import { imageDimensions } from '@immich/native-core';

StorageCore.setMediaLocation('/data');
const env = process.env;
const db = new Kysely({
  dialect: new PostgresDialect({
    pool: new pg.Pool({
      host: env.DB_HOSTNAME || 'database',
      database: env.DB_DATABASE_NAME,
      user: env.DB_USERNAME,
      password: env.DB_PASSWORD,
      max: 4,
    }),
  }),
});

async function publish(row) {
  const { gid, uid, fid, old, aid } = row;
  const file = StorageCore.getPersonThumbnailPath({ ownerId: uid, personGroupId: gid }, 'webp');
  if (![gid, uid, fid, old, aid].every((id) => /^[0-9a-f-]{36}$/.test(id)) || !file.startsWith('/data/thumbs/')) {
    throw new Error('Invalid destination');
  }
  const buffer = Buffer.from(row.webp, 'base64');
  const dims = await imageDimensions(buffer);
  if (dims.width !== dims.height || dims.width < 16 || dims.width > 250) {
    throw new Error('Invalid dimensions');
  }
  const guard = (query) => query
    .where('ownerId', '=', uid)
    .where('personGroupId', '=', gid)
    .where('faceAssetId', '=', old)
    .where('name', '=', '')
    .where('thumbnailPath', '=', '')
    .where('isHidden', '=', false)
    .where('isFavorite', '=', false)
    .where('birthDate', 'is', null)
    .whereRef('createdAt', '=', 'updatedAt');
  const original = await guard(db.selectFrom('person')).select('updateId').executeTakeFirst();
  if (!original) return 'protected';
  const eligible = await db.selectFrom('asset_face as f')
    .innerJoin('asset as a', 'a.id', 'f.assetId')
    .innerJoin('asset_file as af', 'a.id', 'af.assetId')
    .where('f.id', '=', fid).where('f.personGroupId', '=', gid).where('f.ownerId', '=', uid)
    .where('f.deletedAt', 'is', null).where('f.isVisible', '=', true)
    .where('a.id', '=', aid).where('a.ownerId', '=', uid).where('a.visibility', '=', 'timeline')
    .where('a.isOffline', '=', false).where('a.deletedAt', 'is', null).where('a.isEdited', '=', false)
    .where('a.status', '=', 'active').where('af.type', '=', 'preview').where('af.path', '=', row.path)
    .select('af.path').executeTakeFirst();
  if (!eligible) return 'ineligible';
  await access(eligible.path);
  await mkdir(dirname(file), { recursive: true });
  const output = await open(file, 'wx', 0o600);
  try {
    await output.writeFile(buffer);
    await output.close();
  } catch (error) {
    await output.close();
    await unlink(file);
    throw error;
  }
  const result = await guard(db.updateTable('person')).where('updateId', '=', original.updateId)
    .set({ faceAssetId: fid, thumbnailPath: file }).returning('updateId').executeTakeFirst();
  if (!result) {
    await unlink(file);
    return 'protected';
  }
  console.log(JSON.stringify({ uid, gid, old, fid, file, version: result.updateId }));
  return fid === old ? 'filled' : 'reselected';
}

const counts = {};
async function run(row) {
  let status;
  try {
    status = await publish(row);
  } catch (error) {
    status = error.code ?? error.message.slice(0, 36);
  }
  counts[status] = (counts[status] || 0) + 1;
}
try {
  const pending = new Set();
  for await (const line of createInterface({ input: process.stdin })) {
    const job = run(JSON.parse(line));
    pending.add(job);
    job.finally(() => pending.delete(job));
    if (pending.size >= 10) await Promise.race(pending);
  }
  await Promise.all(pending);
} finally {
  await db.destroy();
}
console.error(JSON.stringify(counts));
