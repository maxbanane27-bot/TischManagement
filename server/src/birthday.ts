import { one, q } from './db.js';
import { Mail, sendMail } from './mail.js';
import type { BusinessSettings } from './settings.js';

/** Birthdays (MM-DD) celebrated on a day. People born on 29 February celebrate on the 28th in other years. */
export function birthdaysCelebratedOn(day: string): string[] {
  const [year, md] = [Number(day.slice(0, 4)), day.slice(5)];
  const leap = (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
  return md === '02-28' && !leap ? ['02-28', '02-29'] : [md];
}

/** PLACEHOLDER: wording, layout and the voucher itself are still to be defined by the business. */
export function birthdayMail(member: { first_name: string; email: string }, business: BusinessSettings): Mail {
  return {
    to: member.email,
    subject: `Alles Gute zum Geburtstag, ${member.first_name}!`,
    text: `Hallo ${member.first_name},\n\ndas Team von ${business.name} wünscht dir alles Gute zum Geburtstag!\n\n${business.name}\n${business.address}\n${business.phone}`,
  };
}

export interface BirthdayMember {
  id: number;
  first_name: string;
  last_name: string;
  email: string | null;
  birthday: string;
  consent: boolean;
  sent_at: Date | null;
}

export function membersWithBirthday(day: string): Promise<BirthdayMember[]> {
  return q<BirthdayMember>(
    `SELECT m.id, m.first_name, m.last_name, nullif(m.email, '') AS email, m.birthday,
            m.birthday_mail_consent_at IS NOT NULL AS consent, b.sent_at
     FROM members m LEFT JOIN birthday_mails b ON b.member_id = m.id AND b.year = $2
     WHERE m.active AND to_char(m.birthday, 'MM-DD') = ANY($1::text[])
     ORDER BY m.last_name, m.first_name`,
    [birthdaysCelebratedOn(day), Number(day.slice(0, 4))],
  );
}

/** Sends every outstanding birthday mail of that day, only to members who agreed to it; calling it again never sends a second one. */
export async function sendBirthdayMails(day: string, business: BusinessSettings) {
  const year = Number(day.slice(0, 4));
  const result = { sent: 0, alreadySent: 0, withoutConsent: 0, withoutEmail: 0, failed: [] as { memberId: number; error: string }[] };
  for (const m of await membersWithBirthday(day)) {
    if (!m.consent) {
      result.withoutConsent++;
      continue;
    }
    if (!m.email) {
      result.withoutEmail++;
      continue;
    }
    // claim first: two calls at the same time must not both send
    const claim = await one('INSERT INTO birthday_mails (member_id, year, email) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING RETURNING member_id', [m.id, year, m.email]);
    if (!claim) {
      result.alreadySent++;
      continue;
    }
    try {
      await sendMail(birthdayMail({ first_name: m.first_name, email: m.email }, business));
    } catch (err) {
      await q('DELETE FROM birthday_mails WHERE member_id = $1 AND year = $2', [m.id, year]); // may be tried again
      result.failed.push({ memberId: m.id, error: err instanceof Error ? err.message : String(err) });
      continue;
    }
    await q('UPDATE birthday_mails SET sent_at = now() WHERE member_id = $1 AND year = $2', [m.id, year]);
    result.sent++;
  }
  return result;
}
