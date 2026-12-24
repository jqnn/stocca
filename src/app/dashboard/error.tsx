"use client";

import { useRouter } from "next/navigation";
import { useEffect, useTransition } from "react";
import { useTranslations } from "next-intl";
import { ErrorState } from "~/components/states/error-state";

export default function DashboardError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  const t = useTranslations("errors.unexpected");
  const router = useRouter();
  const [isPending, startTransition] = useTransition();

  useEffect(() => {
    console.error(error);
  }, [error]);

  const retry = () => {
    // Re-run the server components of this segment, then re-render the
    // client boundary once the fresh payload has arrived.
    startTransition(() => {
      router.refresh();
      reset();
    });
  };

  return (
    <ErrorState
      title={t("title")}
      error={error}
      kind="server"
      errorId={error.digest ?? null}
      onRetry={retry}
      retrying={isPending}
      className="flex-1 border-0 py-20"
    />
  );
}
