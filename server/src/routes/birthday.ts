import type { FastifyInstance } from 'fastify';
import { requireAdmin } from '../auth.js';
import { membersWithBirthday, sendBirthdayMails } from '../birthday.js';
import { mailConfigured } from '../mail.js';
import { HttpError } from '../sessions.js';
import { getSettings } from '../settings.js';

const today = () => new Intl.DateTimeFormat('en-CA', { timeZone: process.env.TZ || 'Europe/Vienna' }).format(new Date());

/** Prepared for the birthday vouchers; nothing calls this automatically yet. */
export default async function birthdayRoutes(app: FastifyInstance) {
  app.addHook('preHandler', requireAdmin);

  /** Who has a birthday today, did they agree to the mail, and did they get it? */
  app.get('/api/admin/birthday-mails', async () => ({ mailConfigured: mailConfigured(), members: await membersWithBirthday(today()) }));

  app.post('/api/admin/birthday-mails/send', async () => {
    if (!mailConfigured()) throw new HttpError(503, 'Der E-Mail-Versand ist noch nicht eingerichtet (SMTP_HOST und MAIL_FROM fehlen)');
    return sendBirthdayMails(today(), (await getSettings()).business);
  });
}
