/**
 * Outgoing email over SMTP, configured by an administrator. The settings
 * live in the `Setting` table under {@link SMTP_KEY}; the password is never
 * sent back to the browser.
 */
import { createTransport } from "nodemailer";
import { z } from "zod";
import type { db as appDb } from "~/server/db";
import { smtpSecurity } from "~/lib/validators";

type Db = Pick<typeof appDb, "setting">;

const SMTP_KEY = "mail.smtp";

const storedConfig = z.object({
  enabled: z.boolean(),
  host: z.string(),
  port: z.number().int(),
  security: smtpSecurity,
  user: z.string(),
  password: z.string(),
  from: z.string(),
});

export type SmtpConfig = z.infer<typeof storedConfig>;

export const DEFAULT_SMTP_CONFIG: SmtpConfig = {
  enabled: false,
  host: "",
  port: 587,
  security: "STARTTLS",
  user: "",
  password: "",
  from: "",
};

export async function getSmtpConfig(database: Db): Promise<SmtpConfig> {
  const row = await database.setting.findUnique({ where: { key: SMTP_KEY } });
  const parsed = storedConfig.safeParse(row?.value);
  return parsed.success ? parsed.data : DEFAULT_SMTP_CONFIG;
}

export async function setSmtpConfig(database: Db, config: SmtpConfig) {
  await database.setting.upsert({
    where: { key: SMTP_KEY },
    create: { key: SMTP_KEY, value: config },
    update: { value: config },
  });
}

/** The configuration as shown in the admin area: no password. */
export function publicSmtpConfig({ password, ...config }: SmtpConfig) {
  return { ...config, hasPassword: password.length > 0 };
}

/** Whether mail can be sent at all. */
export function isMailReady(config: SmtpConfig) {
  return config.enabled && config.host !== "" && config.from !== "";
}

export type Mail = {
  to: string;
  subject: string;
  text: string;
  html?: string;
};

export async function sendMail(config: SmtpConfig, mail: Mail) {
  const transport = createTransport({
    host: config.host,
    port: config.port,
    secure: config.security === "TLS",
    requireTLS: config.security === "STARTTLS",
    ignoreTLS: config.security === "NONE",
    auth: config.user
      ? { user: config.user, pass: config.password }
      : undefined,
    connectionTimeout: 15_000,
    greetingTimeout: 15_000,
    socketTimeout: 30_000,
  });
  try {
    await transport.sendMail({ from: config.from, ...mail });
  } finally {
    transport.close();
  }
}

/** Escapes text for the HTML part of a mail. */
export function escapeHtml(value: string) {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}
