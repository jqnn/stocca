import { describe, expect, it } from "vitest";
import { isTicketUrlTemplate, ticketUrl } from "~/lib/ticket-url";

const TEMPLATE = "https://helpdesk.example.com/ticket/{ticket}?tab=notes";

describe("isTicketUrlTemplate", () => {
  it.each([
    TEMPLATE,
    "http://otrs.intern/index.pl?Action=AgentTicketZoom;TicketNumber={ticket}",
    "https://jira.example.com/browse/{ticket}",
  ])("accepts %s", (template) => {
    expect(isTicketUrlTemplate(template)).toBe(true);
  });

  it.each([
    ["no placeholder", "https://helpdesk.example.com/"],
    ["not a web address", "javascript:alert('{ticket}')"],
    ["no address at all", "ticket {ticket}"],
    // otherwise whoever books something decides where the link leads
    ["the ticket as host", "https://{ticket}"],
    ["the ticket in the host", "https://{ticket}.example.com/"],
    ["the ticket as port", "https://example.com:{ticket}/"],
    ["the ticket as user", "https://{ticket}@example.com/"],
  ])("rejects %s", (_, template) => {
    expect(isTicketUrlTemplate(template)).toBe(false);
  });
});

describe("ticketUrl", () => {
  it("puts the ticket number into the address", () => {
    expect(ticketUrl(TEMPLATE, "INC-4711")).toBe(
      "https://helpdesk.example.com/ticket/INC-4711?tab=notes",
    );
  });

  it("leaves out a leading #, which no address expects", () => {
    expect(ticketUrl(TEMPLATE, " #4711")).toBe(
      "https://helpdesk.example.com/ticket/4711?tab=notes",
    );
  });

  it("cannot be led to another address by the ticket", () => {
    expect(ticketUrl(TEMPLATE, "../a?b=1&c#d")).toBe(
      "https://helpdesk.example.com/ticket/..%2Fa%3Fb%3D1%26c%23d?tab=notes",
    );
    // the browser would resolve a segment of only dots
    expect(ticketUrl(TEMPLATE, "..")).toBeNull();
  });

  it("knows no address without a template or a number", () => {
    expect(ticketUrl("", "INC-4711")).toBeNull();
    expect(ticketUrl(TEMPLATE, "#")).toBeNull();
  });
});
