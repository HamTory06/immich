import { SearchRepository } from './dist/repositories/search.repository.js';
import { probes } from './dist/repositories/database.repository.js';
import { VectorIndex } from './dist/enum.js';
import { json } from 'node:stream/consumers';
import assert from 'node:assert/strict';
import { Kysely, PostgresDialect } from 'kysely';
import pg from 'pg';
import { PersonRepository } from './dist/repositories/person.repository.js';
import { PersonService } from './dist/services/person.service.js';
const env = process.env;
const targets = await json(process.stdin);
assert(Array.isArray(targets) && targets.length > 0);
const db = new Kysely({
  dialect: new PostgresDialect({
    pool: new pg.Pool({
      host: env.DB_HOSTNAME || 'database',
      database: env.DB_DATABASE_NAME,
      user: env.DB_USERNAME,
      password: env.DB_PASSWORD,
      options: '-c default_transaction_read_only=on',
    }),
  }),
});
probes[VectorIndex.Face] = 32;
const persons = new PersonRepository(db),
  search = new SearchRepository(db);

const results = [0, 1].map(() => ({ same: 0, other: 0, hold: 0, ms: 0 }));
try {
  for (const target of targets) {
    const f = await persons.getFaceForFacialRecognitionJob(target.id);
    assert(f?.personGroupId && f.personGroupId === target.g, 'Holdout changed');
    for (const mode of [0, 1]) {
      const t = performance.now();
      let result;
      process.env.IMMICH_FACE_CONSENSUS = 'true';
      process.env.IMMICH_FACE_STRICT = 'true';
      process.env.IMMICH_FACE_MULTIVIEW = 'true';
      process.env.IMMICH_FACE_CORROBORATE = mode ? 'true' : 'false';
      const handler = {
        databaseRepository: { withLock: (k, fn) => fn() },
        getConfig: () => ({
          machineLearning: { enabled: true, facialRecognition: { enabled: true, minFaces: 5, maxDistance: 0.4 } },
        }),
        logger: { debug() {}, log() {} },
        personRepository: {
          getFaceForFacialRecognitionJob: () => ({ ...f, personGroupId: null }),
          hasGroupInSameAsset: persons.hasGroupInSameAsset.bind(persons),
          createGroup: () => ({ id: 'new' }),
          getGroupForRecognition: () => ({ personGroupId: 'test' }),
          reassignFaces: ({ newPersonGroupId: g }) => {
            result = g;
          },
        },
        searchRepository: {
          searchFaces: async (options) => {
            const matches = await search.searchFaces({
              ...options,
              numResults: options.numResults + (options.hasPerson ? 1 : 0),
            });
            if (options.hasPerson) return matches.filter((x) => x.id !== target.id).slice(0, options.numResults);
            return matches.map((x) => (x.id === target.id ? { ...x, personGroupId: null } : x));
          },
        },
      };
      await PersonService.prototype.handleRecognizeFaces.call(handler, { id: target.id, deferred: true });
      const row = results[mode];
      row[result === target.g ? 'same' : !result || result === 'new' ? 'hold' : 'other']++;
      row.ms += performance.now() - t;
    }
  }
  console.log(JSON.stringify(results));
} finally {
  await db.destroy();
}
