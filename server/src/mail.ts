import nodemailer from 'nodemailer';

/** Outgoing mail server, configured through the environment so the password is never stored in the database. */
export function mailConfigured(env: NodeJS.ProcessEnv = process.env): boolean {
  return !!(env.SMTP_HOST && env.MAIL_FROM);
}

export interface Mail {
  to: string;
  subject: string;
  text: string;
  html?: string;
}

export async function sendMail(mail: Mail): Promise<void> {
  const port = Number(process.env.SMTP_PORT || 587);
  const transport = nodemailer.createTransport({
    host: process.env.SMTP_HOST,
    port,
    secure: port === 465, // other ports upgrade with STARTTLS if the server offers it
    // a login must never travel unencrypted
    requireTLS: port !== 465 && !!process.env.SMTP_USER,
    auth: process.env.SMTP_USER ? { user: process.env.SMTP_USER, pass: process.env.SMTP_PASSWORD } : undefined,
    connectionTimeout: 10_000,
    greetingTimeout: 10_000,
    socketTimeout: 20_000,
  });
  try {
    await transport.sendMail({ from: process.env.MAIL_FROM, ...mail });
  } finally {
    transport.close();
  }
}
