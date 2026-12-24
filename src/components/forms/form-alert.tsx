"use client";

import * as React from "react";
import { IconAlertCircle } from "@tabler/icons-react";

/**
 * Why saving failed, at the top of a form or dialog. Scrolls into view, as
 * the submit button of a long form can be far below it.
 */
export function FormAlert({
  id,
  message,
}: {
  id?: string;
  message: string | null | undefined;
}) {
  const ref = React.useRef<HTMLDivElement>(null);

  React.useEffect(() => {
    if (message) ref.current?.scrollIntoView({ block: "nearest" });
  }, [message]);

  return (
    // always mounted, so screen readers announce the message when it appears
    <div ref={ref} id={id} role="alert" className="empty:hidden">
      {message && (
        <p className="border-destructive/30 bg-destructive/5 text-destructive flex gap-2 rounded-lg border px-3 py-2.5 text-sm">
          <IconAlertCircle
            className="mt-0.5 size-4 shrink-0"
            aria-hidden="true"
          />
          <span className="min-w-0 wrap-anywhere">{message}</span>
        </p>
      )}
    </div>
  );
}
