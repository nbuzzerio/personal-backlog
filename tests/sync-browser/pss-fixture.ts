import { randomUUID } from 'node:crypto';
import { mkdtemp, rm, realpath, access, rmdir } from 'node:fs/promises';
import {
  createServer,
  type IncomingMessage,
  type ServerResponse,
} from 'node:http';
import { createRequire } from 'node:module';
import { isAbsolute, join, relative, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { appConfig } from '../../config/app';

export const password = 'qa-backlog-passphrase-only';
export const spaceName = 'Backlog QA Household';

export async function startPssFixture() {
  // The Studio adapter supplies the compiled PSS src directory via --backend.
  const build = await realpath(process.env.WORKOUT_SYNC_SERVICE_BUILD ?? '');
  const scratchRoot = await realpath('.dev/studio-scratch');
  const scratch = resolve(build, '../../..');
  const relativeScratch = relative(scratchRoot, scratch);
  if (
    !relativeScratch ||
    relativeScratch.startsWith('..') ||
    isAbsolute(relativeScratch) ||
    relative(join(scratch, 'pss/dist/src'), build)
  ) {
    throw new Error(
      'Use a disposable PSS build at <Studio scratch>/pss/dist/src.',
    );
  }

  const load = (name: string) => import(pathToFileURL(join(build, name)).href);
  const [database, auth, directory, http, config] = await Promise.all([
    load('db/database.js'),
    load('auth/auth.js'),
    load('domain/directory.js'),
    load('http/app.js'),
    load('config.js'),
  ]);
  const express = createRequire(join(build, 'http/app.js'))('express');
  const app = express();
  const candidate = express.static(resolve('dist'), {
    etag: false,
    lastModified: false,
  });
  const previousDist = join(scratch, 'previous/dist');
  const previous = express.static(previousDist, {
    etag: false,
    lastModified: false,
  });
  let frontend = candidate;
  app.use(
    appConfig.basePath,
    (req: IncomingMessage, res: ServerResponse, next: () => void) => {
      res.setHeader('Cache-Control', 'no-store');
      frontend(req, res, next);
    },
  );

  const dir = await mkdtemp(join(scratch, 'sqlite-'));
  const dbPath = join(dir, 'sync.sqlite');
  const server = createServer(app);
  let db: ReturnType<typeof database.openDatabase> | undefined;
  async function close() {
    try {
      if (server.listening) {
        const closed = new Promise<void>((done, reject) =>
          server.close((error) => (error ? reject(error) : done())),
        );
        server.closeAllConnections();
        await closed;
      }
    } finally {
      db?.close();
      await Promise.all(
        ['', '-wal', '-shm'].map((suffix) =>
          rm(dbPath + suffix, { force: true }),
        ),
      );
      await rmdir(dir);
    }
  }

  try {
    db = database.openDatabase(dbPath);
    database.migrate(db);
    database.assertSchema(db);
    const owner = await auth.bootstrapOwner(db, 'qa-backlog-owner', password);
    const spaceId = randomUUID();
    directory.createSpace(db, owner, {
      id: spaceId,
      name: spaceName,
      kind: 'shared',
    });
    const port = Number(process.env.WORKOUT_SYNC_TEST_PORT ?? 0);
    await new Promise<void>((done, reject) => {
      server.once('error', reject);
      server.listen(port, '127.0.0.1', done);
    });
    const address = server.address();
    if (!address || typeof address === 'string')
      throw new Error('Missing fixture address.');
    const origin = `http://127.0.0.1:${address.port}`;
    app.use(
      http.createApp(
        db,
        config.configFromEnv({
          NODE_ENV: 'test',
          PUBLIC_ORIGIN: origin,
          DATABASE_PATH: dbPath,
          BACKUP_DIR: join(dir, 'backups'),
        }),
        () => {},
      ),
    );
    return {
      origin,
      spaceId,
      async servePreviousRelease() {
        await access(join(previousDist, 'sw.js'));
        frontend = previous;
      },
      serveCandidate() {
        frontend = candidate;
      },
      enrollBacklog() {
        // The reviewed PSS commit has no Backlog catalog row. Only seed this
        // test database; all browser traffic uses the unmodified PSS routes.
        db.prepare('INSERT INTO apps (id, name) VALUES (?, ?)').run(
          appConfig.id,
          appConfig.displayName,
        );
      },
      expireSession(token: string): number {
        return db
          .prepare('UPDATE sessions SET expires_at = 0 WHERE token_hash = ?')
          .run(auth.digest(token)).changes;
      },
      recordHistory(recordId: string): unknown[] {
        return db
          .prepare(
            'SELECT snapshot FROM change_log WHERE app_id = ? AND entity_id = ? ORDER BY seq',
          )
          .all(appConfig.id, recordId)
          .map(({ snapshot }: { snapshot: string }) => JSON.parse(snapshot));
      },
      close,
    };
  } catch (error) {
    await close();
    throw error;
  }
}
