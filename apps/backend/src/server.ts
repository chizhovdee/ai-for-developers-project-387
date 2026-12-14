import { buildApp } from './app.js';

const host = process.env['HOST'] ?? '127.0.0.1';
const rawPort = process.env['PORT'] ?? '3000';
const port = Number(rawPort);

if (!/^\d+$/.test(rawPort) || !Number.isInteger(port) || port > 65535) {
  throw new Error('PORT must be an integer between 0 and 65535');
}

const app = await buildApp({
  serveFrontend: process.env['NODE_ENV'] === 'production',
  databasePath: process.env['DATABASE_PATH'],
});

async function shutdown() {
  try {
    await app.close();
  } catch (error) {
    app.log.error(error);
    process.exitCode = 1;
  }
}

process.once('SIGINT', () => void shutdown());
process.once('SIGTERM', () => void shutdown());

try {
  await app.listen({ host, port });
} catch (error) {
  app.log.error(error);
  await app.close();
  process.exitCode = 1;
}
