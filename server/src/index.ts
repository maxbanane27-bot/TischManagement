import Fastify from 'fastify';
import cookie from '@fastify/cookie';
import fastifyStatic from '@fastify/static';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { migrate, waitForDb } from './db.js';
import { ensureDisplayUser, seedIfEmpty } from './seed.js';
import { requireLogin } from './auth.js';
import { addClient } from './events.js';
import { HttpError } from './sessions.js';
import authRoutes from './routes/auth.js';
import floorRoutes from './routes/floor.js';
import memberRoutes from './routes/members.js';
import reservationRoutes from './routes/reservations.js';
import displayRoutes from './routes/display.js';
import adminRoutes from './routes/admin.js';
import birthdayRoutes from './routes/birthday.js';
import reportRoutes from './routes/reports.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const port = Number(process.env.PORT ?? 8080);
const secret = process.env.JWT_SECRET;
if (!secret || secret.length < 16) {
  console.warn('WARNUNG: JWT_SECRET fehlt oder ist zu kurz - bitte in .env setzen.');
}

const app = Fastify({ logger: { level: process.env.LOG_LEVEL ?? 'info' }, bodyLimit: 1024 * 1024 });

app.register(cookie, { secret: secret || 'dev-secret-please-change-me' });

app.setErrorHandler((err: any, _req, reply) => {
  if (err instanceof HttpError) return reply.code(err.status).send({ error: err.message });
  if (err?.code === '23505' && String(err?.constraint).includes('one_open_per_table')) {
    return reply.code(409).send({ error: 'Der Tisch ist bereits belegt' });
  }
  if (err?.validation || err?.statusCode === 400) return reply.code(400).send({ error: 'Ungültige Anfrage' });
  if (err?.statusCode === 413) return reply.code(413).send({ error: 'Datei zu groß' });
  app.log.error(err);
  return reply.code(500).send({ error: 'Interner Fehler – bitte erneut versuchen' });
});

app.get('/api/health', async () => ({ ok: true }));

/** Live update channel for all open browser windows */
app.get('/api/events', { preHandler: requireLogin }, (req, reply) => {
  reply.raw.writeHead(200, {
    'Content-Type': 'text/event-stream',
    'Cache-Control': 'no-cache',
    Connection: 'keep-alive',
    'X-Accel-Buffering': 'no',
  });
  reply.raw.write('retry: 3000\n\n');
  addClient(reply);
  reply.hijack();
});

app.register(authRoutes);
app.register(floorRoutes);
app.register(memberRoutes);
app.register(reservationRoutes);
app.register(displayRoutes);
app.register(adminRoutes);
app.register(birthdayRoutes);
app.register(reportRoutes);

// Serve the built web interface
const webDist = process.env.WEB_DIST ?? path.resolve(here, '../../web/dist');
if (fs.existsSync(webDist)) {
  app.register(fastifyStatic, {
    root: webDist,
    setHeaders: (res, filePath) => {
      // hashed build assets can be cached forever, index.html never
      res.setHeader('Cache-Control', filePath.includes(`${path.sep}assets${path.sep}`) ? 'public, max-age=31536000, immutable' : 'no-cache');
    },
  });
  app.setNotFoundHandler((req, reply) => {
    if (req.url.startsWith('/api/')) return reply.code(404).send({ error: 'Nicht gefunden' });
    return reply.sendFile('index.html');
  });
}

async function main() {
  await waitForDb();
  await migrate();
  await seedIfEmpty();
  await ensureDisplayUser();
  await app.listen({ port, host: '0.0.0.0' });
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
