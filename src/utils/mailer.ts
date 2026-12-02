import nodemailer, { Transporter } from "nodemailer";

let transporter: Transporter | null = null;

/**
 * Lazily built so importing this module never fails a boot that doesn't need
 * email (e.g. local dev without SMTP configured) — the failure only surfaces
 * when a route actually tries to send.
 */
function getTransporter(): Transporter {
  if (transporter) return transporter;

  const { SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASSWORD } = process.env;
  if (!SMTP_HOST || !SMTP_USER || !SMTP_PASSWORD) {
    throw new Error(
      "SMTP is not configured: SMTP_HOST, SMTP_USER and SMTP_PASSWORD are required to send email.",
    );
  }

  transporter = nodemailer.createTransport({
    host: SMTP_HOST,
    port: SMTP_PORT ? parseInt(SMTP_PORT, 10) : 587,
    secure: process.env.SMTP_SECURE === "true",
    auth: { user: SMTP_USER, pass: SMTP_PASSWORD },
  });
  return transporter;
}

export interface OutgoingEmail {
  to: string;
  subject: string;
  html: string;
  text: string;
}

/** Sends one email with an HTML body and a plain-text alternative. */
export async function sendEmail({ to, subject, html, text }: OutgoingEmail): Promise<void> {
  await getTransporter().sendMail({
    from: process.env.SMTP_FROM || process.env.SMTP_USER,
    to,
    subject,
    text,
    html,
  });
}
