/**
 * Daily low-stock email. Once a day, at the configured local time, every
 * manager of a warehouse (with an email address and the digest switched on)
 * gets one mail listing the active articles below their minimum that are not
 * ordered yet. Nothing is sent on days without such articles.
 */
import { createTranslator } from "next-intl";
import { WarehouseRole } from "@prisma/client";
import type { db as appDb } from "~/server/db";
import messages from "~/messages/de-DE";
import { getSettings, readState, writeState } from "~/server/settings";
import { loadReorderList } from "~/server/stock-queries";
import {
  escapeHtml,
  getSmtpConfig,
  isMailReady,
  sendMail,
  type SmtpConfig,
} from "~/server/mail";

type Db = typeof appDb;

const STATE_KEY = "state.lowStockDigest";

export type DigestState = {
  /** Local date ("YYYY-MM-DD") of the last run. */
  date: string;
  at: string;
  sent: number;
  failed: number;
};

/** Local calendar date of `now`, e.g. "2026-12-13". */
export function localDate(now: Date) {
  const pad = (value: number) => String(value).padStart(2, "0");
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

/** Whether the digest is due: past `time` ("HH:MM") and not yet run today. */
export function isDigestDue(time: string, last: DigestState | null, now: Date) {
  const [hours, minutes] = time.split(":").map(Number) as [number, number];
  const minutesNow = now.getHours() * 60 + now.getMinutes();
  if (minutesNow < hours * 60 + minutes) return false;
  return last?.date !== localDate(now);
}

export function getLastDigest(db: Pick<Db, "setting">) {
  return readState<DigestState>(db, STATE_KEY);
}

type Section = {
  warehouse: string;
  rows: Awaited<ReturnType<typeof loadReorderList>>;
};

function publicOrigin() {
  const url = process.env.AUTH_URL ?? process.env.NEXTAUTH_URL;
  try {
    return url ? new URL(url).origin : null;
  } catch {
    return null;
  }
}

export function renderDigest(name: string, sections: Section[]) {
  const t = createTranslator({ locale: "de-DE", messages, namespace: "mail" });
  const units = createTranslator({
    locale: "de-DE",
    messages,
    namespace: "common.units",
  });
  const count = sections.reduce((sum, section) => sum + section.rows.length, 0);
  const origin = publicOrigin();
  const subject = t("digest.subject", { count });

  const lines = [t("digest.greeting", { name }), "", t("digest.intro"), ""];
  for (const section of sections) {
    lines.push(`${section.warehouse}:`);
    for (const row of section.rows) {
      lines.push(
        `- ${row.article.code} ${row.article.name}: ${t("digest.line", {
          quantity: row.quantity,
          minimum: row.minQuantity,
          unit: units(row.article.unit),
          suggestion: row.suggestion,
        })}${row.article.supplier ? ` (${row.article.supplier})` : ""}`,
      );
    }
    lines.push("");
  }
  if (origin)
    lines.push(t("digest.link", { url: `${origin}/dashboard/reorder` }));
  lines.push("", t("digest.footer"));

  const html = [
    `<p>${escapeHtml(t("digest.greeting", { name }))}</p>`,
    `<p>${escapeHtml(t("digest.intro"))}</p>`,
    ...sections.map(
      (section) =>
        `<h3 style="margin:16px 0 4px">${escapeHtml(section.warehouse)}</h3><table cellpadding="4" style="border-collapse:collapse">${section.rows
          .map(
            (row) =>
              `<tr><td><code>${escapeHtml(row.article.code)}</code></td><td>${escapeHtml(row.article.name)}</td><td>${escapeHtml(
                t("digest.line", {
                  quantity: row.quantity,
                  minimum: row.minQuantity,
                  unit: units(row.article.unit),
                  suggestion: row.suggestion,
                }),
              )}</td><td>${escapeHtml(row.article.supplier ?? "")}</td></tr>`,
          )
          .join("")}</table>`,
    ),
    origin
      ? `<p><a href="${escapeHtml(`${origin}/dashboard/reorder`)}">${escapeHtml(t("digest.open"))}</a></p>`
      : "",
    `<p style="color:#666;font-size:12px">${escapeHtml(t("digest.footer"))}</p>`,
  ].join("");

  return { subject, text: lines.join("\n"), html };
}

/** Builds and sends the digest now. Returns the number of mails sent. */
export async function sendLowStockDigest(db: Db, config: SmtpConfig) {
  const warehouses = await db.warehouse.findMany({
    where: { archived: false },
    orderBy: { name: "asc" },
    select: {
      id: true,
      name: true,
      members: {
        where: {
          role: WarehouseRole.MANAGER,
          user: { active: true, lowStockDigest: true, email: { not: null } },
        },
        select: {
          user: {
            select: {
              id: true,
              email: true,
              userName: true,
              displayName: true,
            },
          },
        },
      },
    },
  });

  const recipients = new Map<
    number,
    { email: string; name: string; sections: Section[] }
  >();
  for (const warehouse of warehouses) {
    if (warehouse.members.length === 0) continue;
    const rows = await loadReorderList(db, warehouse.id, { onlyOpen: true });
    if (rows.length === 0) continue;
    for (const { user } of warehouse.members) {
      if (!user.email) continue;
      const entry = recipients.get(user.id) ?? {
        email: user.email,
        name: user.displayName ?? user.userName,
        sections: [],
      };
      entry.sections.push({ warehouse: warehouse.name, rows });
      recipients.set(user.id, entry);
    }
  }

  let sent = 0;
  let failed = 0;
  for (const recipient of recipients.values()) {
    try {
      await sendMail(config, {
        to: recipient.email,
        ...renderDigest(recipient.name, recipient.sections),
      });
      sent++;
    } catch (error) {
      failed++;
      console.error(
        `[digest] Could not send the low-stock email: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  }
  return { sent, failed };
}

/** Sends the digest if it is due (see {@link isDigestDue}). Never throws. */
export async function runLowStockDigest(db: Db, now = new Date()) {
  try {
    const [settings, config, last] = await Promise.all([
      getSettings(db),
      getSmtpConfig(db),
      getLastDigest(db),
    ]);
    if (!isMailReady(config)) return;
    if (!isDigestDue(settings.digestTime, last, now)) return;
    // record the run first, so a slow or failing server is not mailed twice
    await writeState(db, STATE_KEY, {
      date: localDate(now),
      at: now.toISOString(),
      sent: 0,
      failed: 0,
    });
    const result = await sendLowStockDigest(db, config);
    await writeState(db, STATE_KEY, {
      date: localDate(now),
      at: now.toISOString(),
      ...result,
    });
  } catch (error) {
    console.error("[digest] Low-stock email failed:", error);
  }
}
