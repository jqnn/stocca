"use client";

import * as React from "react";
import Link from "next/link";
import { useTranslations } from "next-intl";
import {
  IconAlertTriangle,
  IconCheck,
  IconCopy,
  IconLock,
  IconRefresh,
  IconWifiOff,
} from "@tabler/icons-react";
import { Button } from "~/components/ui/button";
import { errorIdOf, loadErrorKind, type LoadErrorKind } from "~/lib/load-error";
import { cn } from "~/lib/utils";

const ICONS: Partial<Record<LoadErrorKind, typeof IconLock>> = {
  offline: IconWifiOff,
  forbidden: IconLock,
  signedOut: IconLock,
};

/** Error ID with a copy button, so nobody has to retype it. */
export function ErrorId({ id }: { id: string }) {
  const t = useTranslations("errors");
  const [copied, setCopied] = React.useState(false);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(id);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2_000);
    } catch {
      // no clipboard access (e.g. plain HTTP): the ID can still be selected
    }
  };

  return (
    <div className="text-muted-foreground mt-2 flex flex-wrap items-center justify-center gap-x-1 text-xs">
      <span>{t("id")}</span>
      <code className="text-foreground font-mono select-all">{id}</code>
      <Button
        type="button"
        variant="ghost"
        size="sm"
        className="h-7 px-2 text-xs"
        onClick={() => void copy()}
      >
        {copied ? (
          <IconCheck aria-hidden="true" />
        ) : (
          <IconCopy aria-hidden="true" />
        )}
        <span aria-live="polite">{t(copied ? "copied" : "copy")}</span>
      </Button>
    </div>
  );
}

/**
 * Replaces exactly the box whose data failed to load: what failed, why (and
 * whose fault it is) and what to do about it.
 */
export function ErrorState({
  title,
  error,
  kind = loadErrorKind(error),
  errorId = errorIdOf(error),
  onRetry,
  retrying = false,
  className,
}: {
  /** What failed, in plain words: "The articles could not be loaded". */
  title: string;
  error?: unknown;
  /** Overrides the kind derived from `error`. */
  kind?: LoadErrorKind;
  errorId?: string | null;
  onRetry?: () => void;
  retrying?: boolean;
  className?: string;
}) {
  const t = useTranslations("errors");
  const Icon = ICONS[kind] ?? IconAlertTriangle;

  return (
    <div
      role="alert"
      className={cn(
        "flex w-full flex-col items-center justify-center gap-2 rounded-lg border px-6 py-12 text-center",
        className,
      )}
    >
      <div
        aria-hidden="true"
        className="bg-destructive/10 text-destructive mb-2 grid size-11 place-items-center rounded-full"
      >
        <Icon className="size-5" />
      </div>
      <p className="font-display text-base font-semibold">{title}</p>
      <p className="text-muted-foreground max-w-md text-sm text-balance">
        {t(`kinds.${kind}`)}
      </p>
      {kind === "signedOut" ? (
        <Button asChild className="mt-3">
          <Link href="/logout">{t("signIn")}</Link>
        </Button>
      ) : (
        onRetry &&
        kind !== "forbidden" &&
        kind !== "notFound" && (
          <Button
            type="button"
            variant="outline"
            className="mt-3"
            loading={retrying}
            onClick={onRetry}
          >
            <IconRefresh aria-hidden="true" />
            {t("retry")}
          </Button>
        )
      )}
      {errorId && <ErrorId id={errorId} />}
    </div>
  );
}

/** Slim notice above data that is still shown but could not be refreshed. */
export function StaleNotice({
  error,
  offline = false,
  onRetry,
}: {
  error?: unknown;
  offline?: boolean;
  onRetry: () => void;
}) {
  const t = useTranslations("errors");
  return (
    <div
      role="status"
      className="mb-3 flex flex-wrap items-center gap-x-3 gap-y-1 rounded-lg border border-amber-500/40 bg-amber-500/10 py-1.5 pr-1.5 pl-4 text-sm text-amber-800 dark:text-amber-300"
    >
      <IconAlertTriangle className="size-4 shrink-0" aria-hidden="true" />
      <span className="min-w-0 flex-1 basis-48">
        {t("stale")} {t(`kinds.${offline ? "offline" : loadErrorKind(error)}`)}
      </span>
      <Button type="button" size="sm" variant="ghost" onClick={onRetry}>
        <IconRefresh aria-hidden="true" />
        {t("retry")}
      </Button>
    </div>
  );
}
