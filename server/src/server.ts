import { PrismaClient } from '@prisma/client';
import { createApp } from './app';
import { loadConfig } from './config';

const config = loadConfig();
const prisma = new PrismaClient();
const app = createApp(prisma);
const server = app.listen(config.port, '0.0.0.0', () => {
  process.stdout.write(`Register API listening on port ${config.port}\n`);
});

async function shutdown(signal: string) {
  process.stdout.write(`${signal} received; closing gracefully.\n`);
  server.close(async () => {
    await prisma.$disconnect();
    const pool = app.locals.sessionPool as { end?: () => Promise<void> } | undefined;
    await pool?.end?.();
    process.exit(0);
  });
}

process.on('SIGINT', () => void shutdown('SIGINT'));
process.on('SIGTERM', () => void shutdown('SIGTERM'));
