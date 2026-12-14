// Test-only entrypoint: the production application, with a constructor-injected clock.
// Neither the normal server nor its HTTP API exposes clock controls.
import { buildApp } from '../../apps/backend/dist/app.js';
import { readFileSync } from 'node:fs';

const clockSource = process.argv[2];

const app = await buildApp({
  serveFrontend: true,
  databasePath: process.env['DATABASE_PATH'],
  clock: () =>
    new Date(
      clockSource.startsWith('@') ? readFileSync(clockSource.slice(1), 'utf8') : clockSource,
    ),
});
process.once('SIGTERM', () => void app.close());
process.once('SIGINT', () => void app.close());
await app.listen({ host: '127.0.0.1', port: 0 });
