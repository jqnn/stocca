/**
 * Links from ticket numbers to the help desk. The administrator enters the
 * address of a ticket once, with `{ticket}` where its number goes.
 */

/** Stands for the ticket number in the address. */
export const TICKET_PLACEHOLDER = "{ticket}";

function insert(template: string, ticket: string) {
  return template.replaceAll(TICKET_PLACEHOLDER, encodeURIComponent(ticket));
}

/**
 * Whether `template` is a web address with the placeholder after the host:
 * everyone who books can write a ticket number, so the number must not
 * decide which website a link leads to.
 */
export function isTicketUrlTemplate(template: string): boolean {
  if (!template.includes(TICKET_PLACEHOLDER)) return false;
  try {
    const first = new URL(insert(template, "1"));
    const second = new URL(insert(template, "2"));
    return (
      (first.protocol === "https:" || first.protocol === "http:") &&
      first.username === "" &&
      first.password === "" &&
      first.origin === second.origin
    );
  } catch {
    return false;
  }
}

/** The address of a ticket; null if there is no template or no number. */
export function ticketUrl(template: string, ticket: string): string | null {
  const number = ticket.trim().replace(/^#\s*/, "");
  // browsers drop path segments of only dots
  if (template === "" || /^\.*$/.test(number)) return null;
  return insert(template, number);
}
