"use client";

import { useTranslations } from "next-intl";
import { api } from "~/trpc/react";
import { ticketUrl } from "~/lib/ticket-url";
import { cn } from "~/lib/utils";

/**
 * A ticket number, as a link to the help desk if the administrator has set
 * its address. The dashboard layout loads the address with the page.
 */
export function TicketNumber({
  ticket,
  className,
}: {
  ticket: string;
  className?: string;
}) {
  const t = useTranslations("inventory.journal");
  const { data } = api.settings.shared.useQuery();
  const url = ticketUrl(data?.ticketUrlTemplate ?? "", ticket);
  if (url === null) return <span className={className}>{ticket}</span>;
  return (
    <a
      href={url}
      target="_blank"
      rel="noreferrer noopener"
      title={t("openTicket", { ticket })}
      className={cn(
        "decoration-muted-foreground/60 hover:decoration-foreground underline underline-offset-2",
        className,
      )}
    >
      {ticket}
    </a>
  );
}
