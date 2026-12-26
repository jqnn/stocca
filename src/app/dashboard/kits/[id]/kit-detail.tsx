"use client";

import * as React from "react";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { z } from "zod";
import { toast } from "sonner";
import {
  IconEdit,
  IconPackageExport,
  IconPackages,
  IconPlayerPause,
  IconPlayerPlay,
  IconPrinter,
  IconTrash,
} from "@tabler/icons-react";
import { WarehouseRole } from "@prisma/client";
import { api, type RouterOutputs } from "~/trpc/react";
import { EntityTitle, PageHeader } from "~/components/ui/site-header";
import { Button } from "~/components/ui/button";
import { Input } from "~/components/ui/input";
import { DetailView } from "~/components/states/detail-view";
import { EmptyState } from "~/components/ui/empty-state";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "~/components/table/table";
import { FormDialog, FormSubmitError } from "~/components/forms/form-dialog";
import { NumberField } from "~/components/forms/number-field";
import { SelectField } from "~/components/forms/select-field";
import { TextField } from "~/components/forms/text-field";
import { StatusPill } from "~/components/inventory/format";
import { LabelDialog } from "~/components/inventory/label-dialog";
import { ConfirmDialog } from "~/components/inventory/confirm-dialog";
import { ArticlePicker } from "~/components/inventory/article-picker";
import {
  inventoryErrorMessage,
  showInventoryError,
} from "~/components/inventory/errors";
import {
  EMPTY_RECIPIENT,
  RecipientField,
  recipientPayload,
  type RecipientValue,
} from "~/components/inventory/recipient-input";
import { hasWarehouseRole } from "~/lib/warehouse-roles";
import { COMMENT_MAX, QUANTITY_MAX, TICKET_MAX } from "~/lib/validators/limits";
import { KitFormDialog } from "~/app/dashboard/kits/kits-view";

type Kit = RouterOutputs["kit"]["get"];

export function KitDetail({ id }: { id: number }) {
  const t = useTranslations();
  const query = api.kit.get.useQuery({ id });

  return (
    <DetailView
      query={query}
      back={{ href: "/dashboard/kits", label: t("common.sidebar.kits") }}
      errorTitle={t("errors.load.kit")}
      aside
    >
      {(data) => <LoadedKit kit={data} />}
    </DetailView>
  );
}

function LoadedKit({ kit }: { kit: Kit }) {
  const { id } = kit;
  const t = useTranslations();
  const utils = api.useUtils();
  const setItem = api.kit.setItem.useMutation({
    // a changed quantity shows right away and is taken back if saving fails;
    // removing an article waits for the server
    onMutate: async ({ articleId, quantity }) => {
      await utils.kit.get.cancel({ id });
      const previous = utils.kit.get.getData({ id });
      if (quantity > 0) {
        utils.kit.get.setData({ id }, (old) =>
          old
            ? {
                ...old,
                items: old.items.map((item) =>
                  item.article.id === articleId ? { ...item, quantity } : item,
                ),
              }
            : old,
        );
      }
      return { previous };
    },
    onError: (error, _input, context) => {
      if (context?.previous) {
        utils.kit.get.setData({ id }, context.previous);
      }
      showInventoryError(t, error);
    },
    onSettled: () => reload(),
  });
  const setActive = api.kit.setActive.useMutation();
  const [editOpen, setEditOpen] = React.useState(false);
  const [labelOpen, setLabelOpen] = React.useState(false);
  const [bookOpen, setBookOpen] = React.useState(false);
  const [toggleOpen, setToggleOpen] = React.useState(false);

  const reload = React.useCallback(() => {
    void utils.kit.get.invalidate({ id });
    void utils.kit.list.invalidate();
  }, [utils, id]);

  const bookable = kit.warehouses.filter((warehouse) =>
    hasWarehouseRole(warehouse.role, WarehouseRole.STAFF),
  );
  const saveItem = (articleId: number, quantity: number) =>
    setItem.mutate({ kitId: id, articleId, quantity });
  const removing =
    setItem.isPending && setItem.variables.quantity === 0
      ? setItem.variables.articleId
      : null;

  return (
    <>
      <PageHeader
        back={{ href: "/dashboard/kits", label: t("common.sidebar.kits") }}
        title={
          <EntityTitle name={kit.name}>
            {!kit.active && (
              <StatusPill tone="muted">
                {t("inventory.articles.inactive")}
              </StatusPill>
            )}
          </EntityTitle>
        }
        description={kit.description}
        actions={
          <>
            {kit.active && bookable.length > 0 && kit.items.length > 0 && (
              <Button onClick={() => setBookOpen(true)}>
                <IconPackageExport aria-hidden="true" />
                {t("inventory.kits.book")}
              </Button>
            )}
            <Button variant="outline" onClick={() => setLabelOpen(true)}>
              <IconPrinter aria-hidden="true" />
              {t("inventory.labels.print")}
            </Button>
            {kit.canEdit && (
              <>
                <Button variant="outline" onClick={() => setEditOpen(true)}>
                  <IconEdit aria-hidden="true" />
                  {t("common.edit")}
                </Button>
                <Button variant="ghost" onClick={() => setToggleOpen(true)}>
                  {kit.active ? (
                    <IconPlayerPause aria-hidden="true" />
                  ) : (
                    <IconPlayerPlay aria-hidden="true" />
                  )}
                  {t(
                    kit.active
                      ? "inventory.articles.deactivate"
                      : "inventory.articles.activate",
                  )}
                </Button>
              </>
            )}
          </>
        }
      />

      <div className="grid gap-6 lg:grid-cols-[18rem_1fr]">
        <aside className="flex flex-col gap-4">
          <dl className="grid gap-3 text-sm">
            <div>
              <dt className="text-muted-foreground text-xs">
                {t("inventory.articles.code")}
              </dt>
              <dd>
                <code>{kit.code}</code>
              </dd>
            </div>
          </dl>
          <section aria-labelledby="kit-availability">
            <h2
              id="kit-availability"
              className="text-muted-foreground mb-2 text-xs font-medium tracking-wide uppercase"
            >
              {t("inventory.kits.availability")}
            </h2>
            <ul className="divide-y rounded-lg border text-sm">
              {kit.warehouses.map((warehouse) => (
                <li
                  key={warehouse.id}
                  className="flex items-center justify-between gap-3 px-3 py-2"
                >
                  <span className="min-w-0 truncate" title={warehouse.name}>
                    {warehouse.name}
                  </span>
                  <span
                    className={
                      warehouse.kits === 0
                        ? "text-destructive shrink-0 font-medium tabular-nums"
                        : "shrink-0 tabular-nums"
                    }
                  >
                    {t("inventory.kits.kitsCount", { count: warehouse.kits })}
                  </span>
                </li>
              ))}
            </ul>
            <p className="text-muted-foreground mt-2 text-xs">
              {t("inventory.kits.availabilityHint")}
            </p>
          </section>
        </aside>

        <section
          aria-labelledby="kit-items"
          className="flex min-w-0 flex-col gap-3"
        >
          <h2 id="kit-items" className="font-display text-lg font-semibold">
            {t("inventory.kits.contents")}
          </h2>
          {kit.canEdit && (
            <ArticlePicker
              label={t("inventory.kits.addArticle")}
              onPick={(article) => {
                const existing = kit.items.find(
                  (item) => item.article.id === article.id,
                );
                saveItem(article.id, (existing?.quantity ?? 0) + 1);
              }}
            />
          )}
          {kit.items.length === 0 ? (
            <EmptyState
              icon={<IconPackages />}
              title={t("inventory.kits.noItems")}
              description={
                kit.canEdit ? t("inventory.kits.noItemsHint") : undefined
              }
            />
          ) : (
            <div className="overflow-hidden rounded-lg border">
              <Table>
                <TableHeader>
                  <TableRow className="hover:bg-transparent">
                    <TableHead>{t("inventory.journal.article")}</TableHead>
                    <TableHead className="text-right">
                      {t("inventory.kits.perKit")}
                    </TableHead>
                    <TableHead />
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {kit.items.map((item) => (
                    <TableRow key={item.article.id}>
                      <TableCell
                        className="max-w-72 truncate"
                        title={item.article.name}
                      >
                        <Link
                          href={`/dashboard/articles/${item.article.id}`}
                          className="font-medium hover:underline"
                        >
                          {item.article.name}
                        </Link>
                        <span className="text-muted-foreground ml-1.5 font-mono text-[11px]">
                          {item.article.code}
                        </span>
                        {!item.article.active && (
                          <span className="ml-2">
                            <StatusPill tone="muted">
                              {t("inventory.articles.inactive")}
                            </StatusPill>
                          </span>
                        )}
                      </TableCell>
                      <TableCell className="text-right">
                        {kit.canEdit ? (
                          <QuantityInput
                            value={item.quantity}
                            label={t("inventory.kits.perKit")}
                            onCommit={(quantity) =>
                              saveItem(item.article.id, quantity)
                            }
                          />
                        ) : (
                          <span className="tabular-nums">
                            {item.quantity}{" "}
                            {t(`common.units.${item.article.unit}`)}
                          </span>
                        )}
                      </TableCell>
                      <TableCell className="text-right">
                        {kit.canEdit && (
                          <Button
                            variant="ghost"
                            size="icon"
                            aria-label={t("inventory.kits.removeArticle")}
                            title={t("inventory.kits.removeArticle")}
                            loading={removing === item.article.id}
                            onClick={() => saveItem(item.article.id, 0)}
                          >
                            <IconTrash />
                          </Button>
                        )}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          )}
        </section>
      </div>

      {editOpen && (
        <KitFormDialog kit={kit} setOpen={setEditOpen} onSaved={reload} />
      )}
      {labelOpen && (
        <LabelDialog
          open
          setOpen={setLabelOpen}
          articleIds={[]}
          kitIds={[kit.id]}
        />
      )}
      {bookOpen && (
        <BookKitDialog kit={kit} setOpen={setBookOpen} onDone={reload} />
      )}
      {toggleOpen && (
        <ConfirmDialog
          open
          setOpen={setToggleOpen}
          title={t(
            kit.active
              ? "inventory.kits.deactivateTitle"
              : "inventory.kits.activateTitle",
          )}
          confirmLabel={t(
            kit.active
              ? "inventory.articles.deactivate"
              : "inventory.articles.activate",
          )}
          onConfirm={async () => {
            await setActive.mutateAsync({ id: kit.id, active: !kit.active });
            reload();
          }}
        />
      )}
    </>
  );
}

/** Number input that saves on blur or Enter (not on every keystroke). */
export function QuantityInput({
  value,
  label,
  min = 1,
  onCommit,
}: {
  value: number;
  label: string;
  min?: number;
  onCommit: (value: number) => void;
}) {
  const [draft, setDraft] = React.useState(String(value));
  React.useEffect(() => setDraft(String(value)), [value]);
  const commit = () => {
    const next = Math.min(
      Math.max(Math.trunc(Number(draft)), min),
      QUANTITY_MAX,
    );
    if (!Number.isFinite(next) || next === value) {
      setDraft(String(value));
      return;
    }
    onCommit(next);
  };
  return (
    <Input
      type="number"
      inputMode="numeric"
      min={min}
      max={QUANTITY_MAX}
      value={draft}
      aria-label={label}
      onChange={(event) => setDraft(event.target.value)}
      onBlur={commit}
      onKeyDown={(event) => {
        if (event.key === "Enter") {
          event.preventDefault();
          commit();
        }
      }}
      className="ml-auto h-8 w-20 text-right tabular-nums"
    />
  );
}

function BookKitDialog({
  kit,
  setOpen,
  onDone,
}: {
  kit: Kit;
  setOpen: (open: boolean) => void;
  onDone: () => void;
}) {
  const t = useTranslations();
  const book = api.kit.book.useMutation();
  const utils = api.useUtils();
  const warehouses = kit.warehouses.filter((warehouse) =>
    hasWarehouseRole(warehouse.role, WarehouseRole.STAFF),
  );

  return (
    <FormDialog
      open
      setOpen={setOpen}
      title={t("inventory.kits.bookTitle", { name: kit.name })}
      description={t("inventory.kits.bookDescription", {
        count: kit.items.length,
      })}
      submitLabel={t("inventory.article.book")}
      schema={z.object({
        warehouseId: z.string().min(1).transform(Number),
        type: z.enum(["WITHDRAWAL", "RECEIPT", "RETURN"]),
        quantity: z.number().int().min(1).max(QUANTITY_MAX),
        recipient: z.custom<RecipientValue>(),
        ticket: z.string().trim().max(TICKET_MAX),
        comment: z.string().trim().max(COMMENT_MAX),
      })}
      defaultValues={{
        warehouseId: warehouses.length === 1 ? String(warehouses[0]!.id) : "",
        type: "WITHDRAWAL",
        quantity: 1,
        recipient: EMPTY_RECIPIENT,
        ticket: "",
        comment: "",
      }}
      onSubmit={async (values) => {
        const result = await book
          .mutateAsync({
            kitId: kit.id,
            warehouseId: values.warehouseId,
            type: values.type,
            quantity: values.quantity,
            comment: values.comment || null,
            ...(values.type !== "RECEIPT" &&
              recipientPayload(values.recipient)),
            ticket: values.ticket || null,
          })
          .catch((error: unknown) => {
            const message = inventoryErrorMessage(t, error);
            if (message) throw new FormSubmitError(message);
            throw error;
          });
        const warnings = result.bookings.filter(
          (booking) => booking.negative || booking.belowMinimum,
        ).length;
        const message = t("inventory.kits.booked", {
          count: result.bookings.length,
        });
        if (warnings > 0) {
          toast.warning(message, {
            description: t("inventory.kits.bookedWarnings", {
              count: warnings,
            }),
          });
        } else {
          toast.success(message);
        }
        void utils.booking.invalidate();
        onDone();
        setOpen(false);
      }}
    >
      {({ control, watch }) => (
        <>
          <SelectField
            control={control}
            name="warehouseId"
            label={t("inventory.warehouse")}
            required
            options={warehouses.map((warehouse) => ({
              value: String(warehouse.id),
              label: `${warehouse.name} (${t("inventory.kits.kitsCount", {
                count: warehouse.kits,
              })})`,
            }))}
          />
          <SelectField
            control={control}
            name="type"
            label={t("inventory.scan.mode")}
            required
            options={(["WITHDRAWAL", "RECEIPT", "RETURN"] as const).map(
              (type) => ({
                value: type,
                label: t(`common.bookingTypes.${type}`),
              }),
            )}
          />
          <NumberField
            control={control}
            name="quantity"
            label={t("inventory.kits.kitQuantity")}
            required
            min={1}
            max={QUANTITY_MAX}
          />
          {watch("type") !== "RECEIPT" && (
            <RecipientField
              control={control}
              name="recipient"
              label={t(
                watch("type") === "RETURN"
                  ? "inventory.recipient.returnLabel"
                  : "inventory.recipient.label",
              )}
              description={t("inventory.recipient.hint")}
            />
          )}
          <TextField
            control={control}
            name="ticket"
            label={t("inventory.journal.ticket")}
            placeholder={t("inventory.recipient.ticketPlaceholder")}
            maxLength={TICKET_MAX}
          />
          <TextField
            control={control}
            name="comment"
            label={t("inventory.scan.comment")}
            maxLength={COMMENT_MAX}
          />
        </>
      )}
    </FormDialog>
  );
}
