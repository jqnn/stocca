import type { ReactNode } from "react";
import { AuthMethodType } from "@prisma/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { getQueryKey } from "@trpc/react-query";
import { NextIntlClientProvider } from "next-intl";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import CreateUserDialog from "~/app/dashboard/(admin)/users/(dialogs)/create-user";
import messages from "~/messages/en-US";
import { api } from "~/trpc/react";

// the portal needs a DOM: render the dialog in place instead
vi.mock(import("@radix-ui/react-dialog"), async (importOriginal) => ({
  ...(await importOriginal()),
  Portal: ({ children }: { children?: ReactNode }) => children,
}));

// browsers have a global `status`, so using it by mistake does not throw (#26)
vi.stubGlobal("status", "");

const loaded = async () => [
  { id: 1, type: AuthMethodType.LOCAL, description: "Local" },
];
const failed = async () => {
  throw new Error("not reachable");
};

/** Requests the auth methods once per given answer, then opens the dialog. */
async function isCreateDisabled(...answers: (() => Promise<unknown>)[]) {
  const queryClient = new QueryClient({
    // show a failed request as such instead of starting over
    defaultOptions: { queries: { retry: false, retryOnMount: false } },
  });
  const queryKey = getQueryKey(api.authMethod.findAll, undefined, "query");
  for (const queryFn of answers) {
    await queryClient.prefetchQuery({ queryKey, queryFn });
  }

  const html = renderToStaticMarkup(
    <NextIntlClientProvider locale="en-US" timeZone="UTC" messages={messages}>
      <QueryClientProvider client={queryClient}>
        <api.Provider
          client={api.createClient({ links: [] })}
          queryClient={queryClient}
        >
          <CreateUserDialog open setOpen={() => undefined} />
        </api.Provider>
      </QueryClientProvider>
    </NextIntlClientProvider>,
  );
  const button = /<button[^>]* type="submit"[^>]*>/.exec(html)?.[0];
  if (!button) throw new Error("The dialog has no submit button");
  return button.includes(' disabled=""');
}

describe("CreateUserDialog", () => {
  it("can be submitted once the auth methods have loaded", async () => {
    expect(await isCreateDisabled(loaded)).toBe(false);
  });

  it("cannot be submitted while the auth methods are loading", async () => {
    expect(await isCreateDisabled()).toBe(true);
  });

  it("cannot be submitted when loading the auth methods failed", async () => {
    expect(await isCreateDisabled(failed)).toBe(true);
  });

  it("can still be submitted when a later refresh fails", async () => {
    expect(await isCreateDisabled(loaded, failed)).toBe(false);
  });
});
