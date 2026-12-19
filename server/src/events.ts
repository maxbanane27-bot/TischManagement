import type { FastifyReply } from 'fastify';

/** Server-Sent Events: notify all open browsers that data changed so they refresh. */
const clients = new Set<FastifyReply>();

export type ChangeTopic = 'floor' | 'reservations' | 'members' | 'clubs' | 'config' | 'sessions' | 'display';

export function addClient(reply: FastifyReply) {
  clients.add(reply);
  reply.raw.on('close', () => clients.delete(reply));
}

export function broadcast(...topics: ChangeTopic[]) {
  const payload = `event: change\ndata: ${JSON.stringify({ topics })}\n\n`;
  for (const c of clients) {
    try {
      c.raw.write(payload);
    } catch {
      clients.delete(c);
    }
  }
}

setInterval(() => {
  for (const c of clients) {
    try {
      c.raw.write(': ping\n\n');
    } catch {
      clients.delete(c);
    }
  }
}, 25_000).unref();
