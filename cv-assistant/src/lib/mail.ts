// Motivation vs Logic:
// Motivation: password reset emails must leave through the same SMTP account the other project uses, over TLS 1.2 or later, and a test must never send real mail.
// Logic: SMTP_HOST, SMTP_PORT, SMTP_USER and SMTP_PASSWORD all have to be set, or there is no sender and the caller says so. The options follow the
// reference FreeRouter mailer. Tests replace the sender with a fake through setMailSenderForTests.
import nodemailer from "nodemailer";

export type MailMessage = { to: string; subject: string; text: string };
export type MailSender = (message: MailMessage) => Promise<void>;
export type SmtpSettings = { host: string; port: number; user: string; password: string };

let override: MailSender | null = null;

/** Tests only: replaces the sender. Pass null to go back to the SMTP settings. */
export function setMailSenderForTests(sender: MailSender | null) {
  override = sender;
}

/** The SMTP settings, or null when any of the four is missing or the port is not a valid port number. */
export function smtpSettings(env: NodeJS.ProcessEnv = process.env): SmtpSettings | null {
  const host = env.SMTP_HOST?.trim() ?? "";
  const user = env.SMTP_USER?.trim() ?? "";
  const password = env.SMTP_PASSWORD ?? "";
  const port = Number(env.SMTP_PORT?.trim() ?? "");
  if (!host || !user || !password.replace(/\s/g, "") || !Number.isInteger(port) || port < 1 || port > 65535) return null;
  return { host, port, user, password };
}

/** TLS 1.2 or later. Port 465 uses TLS from the start; port 587 must upgrade to TLS. Spaces in the password are dropped, as the reference does. */
export function smtpTransportOptions(settings: SmtpSettings) {
  return {
    host: settings.host,
    port: settings.port,
    secure: settings.port === 465,
    requireTLS: settings.port === 587,
    auth: { user: settings.user, pass: settings.password.replace(/\s/g, "") },
    tls: { minVersion: "TLSv1.2" as const },
  };
}

/** The sender for this process: the test override if one is set, else SMTP when it is configured, else null. */
export function mailSenderFromEnv(env: NodeJS.ProcessEnv = process.env): MailSender | null {
  if (override) return override;
  const settings = smtpSettings(env);
  if (!settings) return null;
  return async (message) => {
    // A transport per message: sends are rare, and this keeps a changed setting from being held by a cached connection.
    const transport = nodemailer.createTransport(smtpTransportOptions(settings));
    try {
      await transport.sendMail({ from: `CV Assistant <${settings.user}>`, to: message.to, subject: message.subject, text: message.text });
    } finally {
      transport.close();
    }
  };
}
