"use client";

import * as React from "react";
import { useTranslations } from "next-intl";
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "~/components/ui/alert-dialog";
import { Button } from "~/components/ui/button";
import { FormAlert } from "~/components/forms/form-alert";
import { inventoryErrorMessage } from "~/components/inventory/errors";
import { describeError } from "~/lib/load-error";

/** Confirmation for an action; stays open while `onConfirm` runs. */
export function ConfirmDialog({
  open,
  setOpen,
  title,
  description,
  confirmLabel,
  destructive = false,
  onConfirm,
  children,
}: {
  open: boolean;
  setOpen: (open: boolean) => void;
  title: string;
  description?: React.ReactNode;
  confirmLabel: string;
  destructive?: boolean;
  /**
   * Resolve to close the dialog. If it throws, the dialog stays open, says
   * why and lets the user try again.
   */
  onConfirm: () => Promise<void>;
  children?: React.ReactNode;
}) {
  const t = useTranslations();
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  return (
    <AlertDialog
      open={open}
      onOpenChange={(next) => {
        if (!busy) setOpen(next);
      }}
    >
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{title}</AlertDialogTitle>
          {description && (
            <AlertDialogDescription>{description}</AlertDialogDescription>
          )}
        </AlertDialogHeader>
        <FormAlert message={error} />
        {children}
        <AlertDialogFooter>
          <AlertDialogCancel disabled={busy}>
            {t("common.cancel")}
          </AlertDialogCancel>
          <Button
            variant={destructive ? "destructive" : "default"}
            loading={busy}
            onClick={() => {
              setBusy(true);
              setError(null);
              onConfirm()
                .then(() => setOpen(false))
                .catch((reason: unknown) =>
                  setError(
                    inventoryErrorMessage(t, reason) ??
                      describeError(t, reason),
                  ),
                )
                .finally(() => setBusy(false));
            }}
          >
            {confirmLabel}
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
