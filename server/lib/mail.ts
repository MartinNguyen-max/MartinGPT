import { createTransport } from 'nodemailer';
import { config } from '../config.ts';

export interface Mail {
  to: string;
  subject: string;
  text: string;
  replyTo?: string;
}

export interface Mailer {
  enabled: boolean;
  /** Never throws: a mail server that is down must not break the request that triggered the mail. */
  send(mail: Mail): Promise<void>;
}

export function createMailer(): Mailer {
  if (!config.smtpUrl) {
    return {
      enabled: false,
      send: async ({ to, subject, text }) => {
        // In development the text is shown here, so reset links can be tried without a mail server.
        if (!config.isProduction) console.info(`[mail not sent, SMTP_URL is missing] ${to}: ${subject}\n${text}`);
      },
    };
  }
  const transport = createTransport(config.smtpUrl);
  return {
    enabled: true,
    send: async (mail) => {
      try {
        await transport.sendMail({ from: config.mailFrom, ...mail });
      } catch (error) {
        console.error('Could not send mail', error);
      }
    },
  };
}
