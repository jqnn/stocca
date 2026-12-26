"use client";

import * as React from "react";
import { useFormatter, useTranslations } from "next-intl";
import { toast } from "sonner";
import { z } from "zod";
import { api, type RouterOutputs } from "~/trpc/react";
import {
  FormControl,
  FormField,
  FormItem,
  FormMessage,
} from "~/components/ui/form";
import { Input } from "~/components/ui/input";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "~/components/table/table";
import {
  FormDialog,
  FormSubmitError,
  type FormDialogForm,
} from "~/components/forms/form-dialog";
import { TextField } from "~/components/forms/text-field";
import { COMMENT_MAX } from "~/lib/validators/limits";
import { cn } from "~/lib/utils";
import { recipientLabel } from "~/app/dashboard/reservations/reservations-view";

type Reservation = RouterOutputs["reservation"]["get"];
type Item = Reservation["items"][number];
type Line = Item & { remaining: number };
type Values = { quantities: (number | undefined)[]; comment: string };
type Issue = { quantities: number[]; comment: string };

/** Pieces of a line that are still to be handed out. */
export function remainingOf(item: Pick<Item, "quantity" | "issued">) {
  return item.quantity - item.issued;
}

function schemaFor(lines: Line[]): z.ZodType<Issue, Values> {
  return z.object({
    quantities: z.array(z.number().int().min(0)).check((ctx) => {
      ctx.value.forEach((quantity, index) => {
        const maximum = lines[index]?.remaining ?? 0;
        if (quantity <= maximum) return;
        ctx.issues.push({
          code: "too_big",
          origin: "number",
          maximum,
          inclusive: true,
          input: quantity,
          path: [index],
        });
      });
    }),
    comment: z.string().trim().max(COMMENT_MAX),
  });
}

/**
 * Hands out the reservation, completely or only what is there already. The
 * rest stays reserved until it is issued as well.
 */
export function IssueDialog({
  reservation,
  setOpen,
  onIssued,
}: {
  reservation: Reservation;
  setOpen: (open: boolean) => void;
  onIssued: () => void;
}) {
  const t = useTranslations();
  const fulfill = api.reservation.fulfill.useMutation();
  // a reload in the background must not move the rows under the inputs
  const [lines] = React.useState<Line[]>(() =>
    reservation.items
      .map((item) => ({ ...item, remaining: remainingOf(item) }))
      .filter((line) => line.remaining > 0),
  );
  const schema = React.useMemo(() => schemaFor(lines), [lines]);
  const recipient = recipientLabel(reservation);

  return (
    <FormDialog
      open
      setOpen={setOpen}
      contentClassName="sm:max-w-xl"
      title={t("inventory.reservations.fulfillTitle")}
      description={
        recipient
          ? t("inventory.reservations.fulfillDescription", { recipient })
          : t("inventory.reservations.fulfillDescriptionNobody")
      }
      submitLabel={t("inventory.reservations.fulfill")}
      schema={schema}
      defaultValues={{
        quantities: lines.map((line) =>
          Math.max(0, Math.min(line.remaining, line.available)),
        ),
        comment: "",
      }}
      onSubmit={async (values) => {
        if (values.quantities.every((quantity) => quantity === 0)) {
          throw new FormSubmitError(t("inventory.reservations.fulfillNothing"));
        }
        const result = await fulfill.mutateAsync({
          id: reservation.id,
          comment: values.comment || null,
          items: lines.map((line, index) => ({
            articleId: line.article.id,
            quantity: values.quantities[index] ?? 0,
          })),
        });
        toast.success(
          t("inventory.reservations.fulfilled", { count: result.bookings }),
          {
            description: result.closed
              ? undefined
              : t("inventory.reservations.restReserved"),
          },
        );
        onIssued();
        setOpen(false);
      }}
    >
      {(form) => (
        <>
          <Lines form={form} lines={lines} />
          <TextField
            control={form.control}
            name="comment"
            label={t("inventory.scan.comment")}
            placeholder={t("inventory.reservations.fulfillComment", {
              title: reservation.title,
            })}
            maxLength={COMMENT_MAX}
          />
        </>
      )}
    </FormDialog>
  );
}

function Lines({
  form,
  lines,
}: {
  form: FormDialogForm<Values, Issue>;
  lines: Line[];
}) {
  const t = useTranslations();
  const format = useFormatter();
  const quantities = form.watch("quantities");
  const left = lines.reduce(
    (sum, line, index) =>
      sum + Math.max(0, line.remaining - (Number(quantities[index]) || 0)),
    0,
  );

  return (
    <div className="grid gap-2">
      <div className="max-h-[45vh] overflow-y-auto rounded-lg border">
        <Table>
          <TableHeader>
            <TableRow className="hover:bg-transparent">
              <TableHead>{t("inventory.journal.article")}</TableHead>
              <TableHead className="text-right">
                {t("inventory.reservations.remaining")}
              </TableHead>
              <TableHead className="text-right">
                {t("inventory.reservations.free")}
              </TableHead>
              <TableHead className="text-right">
                {t("inventory.reservations.fulfill")}
              </TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {lines.map((line, index) => (
              <TableRow key={line.article.id} className="hover:bg-transparent">
                <TableCell className="w-full max-w-0">
                  <div
                    className="truncate font-medium"
                    title={line.article.name}
                  >
                    {line.article.name}
                  </div>
                  <div className="text-muted-foreground truncate text-xs">
                    <span className="font-mono">{line.article.code}</span>
                    {line.location && ` · ${line.location}`}
                  </div>
                </TableCell>
                <TableCell className="text-right tabular-nums">
                  {format.number(line.remaining)}
                </TableCell>
                <TableCell
                  className={cn(
                    "text-right tabular-nums",
                    (Number(quantities[index]) || 0) > line.available &&
                      "text-destructive font-medium",
                  )}
                >
                  {format.number(line.available)}
                </TableCell>
                <TableCell>
                  <FormField
                    control={form.control}
                    name={`quantities.${index}`}
                    render={({ field }) => (
                      <FormItem className="justify-items-end gap-1">
                        <FormControl>
                          <Input
                            {...field}
                            type="number"
                            inputMode="numeric"
                            min={0}
                            max={line.remaining}
                            aria-label={t(
                              "inventory.reservations.fulfillQuantity",
                              { article: line.article.name },
                            )}
                            className="h-8 w-20 text-right tabular-nums"
                            value={
                              field.value === undefined ||
                              Number.isNaN(field.value)
                                ? ""
                                : field.value
                            }
                            onChange={(event) =>
                              field.onChange(
                                event.target.value === ""
                                  ? undefined
                                  : event.target.valueAsNumber,
                              )
                            }
                          />
                        </FormControl>
                        <FormMessage className="text-xs" />
                      </FormItem>
                    )}
                  />
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
      <p className="text-muted-foreground text-sm" role="status">
        {t("inventory.reservations.leftAfter", { count: left })}
      </p>
    </div>
  );
}
