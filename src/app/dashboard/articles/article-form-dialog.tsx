"use client";

import * as React from "react";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { z } from "zod";
import { IconPhoto, IconTrash } from "@tabler/icons-react";
import { Unit, WarehouseRole } from "@prisma/client";
import { api, type RouterOutputs } from "~/trpc/react";
import { FormDialog, FormSubmitError } from "~/components/forms/form-dialog";
import { TextField } from "~/components/forms/text-field";
import { SelectField } from "~/components/forms/select-field";
import { NumberField } from "~/components/forms/number-field";
import { TextareaField } from "~/components/forms/textarea-field";
import { nameSchema } from "~/components/forms/schemas";
import { Button } from "~/components/ui/button";
import { Label } from "~/components/ui/label";
import {
  DESCRIPTION_MAX,
  QUANTITY_MAX,
  URL_MAX,
  VARCHAR_MAX,
} from "~/lib/validators/limits";
import { downscaleImage } from "~/lib/article-image";
import { hasWarehouseRole } from "~/lib/warehouse-roles";
import { inventoryErrorMessage } from "~/components/inventory/errors";
import { useDemo } from "~/context/DemoProvider";

type Article = RouterOutputs["article"]["get"];

const optionalText = z.string().trim().max(VARCHAR_MAX);

const articleFormSchema = z.object({
  name: nameSchema,
  categoryId: z.string().min(1).transform(Number),
  unit: z.nativeEnum(Unit),
  description: z.string().trim().max(DESCRIPTION_MAX),
  manufacturer: optionalText,
  manufacturerNumber: optionalText,
  supplier: optionalText,
  compatibleWith: z.string().trim().max(DESCRIPTION_MAX),
  orderUrl: z
    .string()
    .trim()
    .max(URL_MAX)
    .refine((value) => value === "" || /^https?:\/\/\S+$/i.test(value)),
  image: z.string().nullable(),
  code: z.string().trim().max(VARCHAR_MAX),
  stockWarehouseId: z.string(),
  stockQuantity: z.number().int().min(0).max(QUANTITY_MAX).optional(),
  stockMin: z.number().int().min(0).max(QUANTITY_MAX).optional(),
  stockLocation: optionalText,
});
type ArticleFormInput = z.input<typeof articleFormSchema>;

/** Creates an article, or edits `article` when given. */
export function ArticleFormDialog({
  open,
  setOpen,
  article,
  initialCode,
  onSaved,
}: {
  open: boolean;
  setOpen: (open: boolean) => void;
  article?: Article;
  /** Barcode of an unknown label scanned in the scan view. */
  initialCode?: string | null;
  onSaved: (article: { id: number; code: string; name: string }) => void;
}) {
  const t = useTranslations();
  const categories = api.category.list.useQuery();
  const warehouses = api.warehouse.list.useQuery({});
  const create = api.article.create.useMutation();
  const update = api.article.update.useMutation();
  const editing = article !== undefined;
  // visitors of a demo cannot add photos or links (see the article router)
  const demo = useDemo() !== null;

  const bookable = (warehouses.data ?? []).filter((warehouse) =>
    hasWarehouseRole(warehouse.role, WarehouseRole.STAFF),
  );

  const defaultValues: ArticleFormInput = {
    name: article?.name ?? "",
    categoryId: article ? String(article.categoryId) : "",
    unit: article?.unit ?? Unit.PIECE,
    description: article?.description ?? "",
    manufacturer: article?.manufacturer ?? "",
    manufacturerNumber: article?.manufacturerNumber ?? "",
    supplier: article?.supplier ?? "",
    compatibleWith: article?.compatibleWith ?? "",
    orderUrl: article?.orderUrl ?? "",
    image: article?.image ?? null,
    code: initialCode ?? "",
    stockWarehouseId: "",
    stockQuantity: undefined,
    stockMin: undefined,
    stockLocation: "",
  };

  return (
    <FormDialog
      open={open}
      setOpen={setOpen}
      title={t(
        editing
          ? "inventory.articles.editTitle"
          : "inventory.articles.newTitle",
      )}
      description={t(
        editing
          ? "inventory.articles.editDescription"
          : "inventory.articles.newDescription",
      )}
      submitLabel={t(editing ? "common.save" : "common.create")}
      schema={articleFormSchema}
      defaultValues={defaultValues}
      contentClassName="sm:max-w-2xl max-h-[90dvh] overflow-y-auto"
      submitDisabled={categories.isPending}
      onSubmit={async (values) => {
        const data = {
          name: values.name,
          categoryId: values.categoryId,
          unit: values.unit,
          description: values.description,
          manufacturer: values.manufacturer,
          manufacturerNumber: values.manufacturerNumber,
          supplier: values.supplier,
          compatibleWith: values.compatibleWith,
          orderUrl: values.orderUrl,
          image: values.image,
        };
        try {
          if (article) {
            onSaved(await update.mutateAsync({ ...data, id: article.id }));
          } else {
            const warehouseId = Number(values.stockWarehouseId);
            onSaved(
              await create.mutateAsync({
                ...data,
                code: values.code || null,
                initialStock: warehouseId
                  ? {
                      warehouseId,
                      quantity: values.stockQuantity ?? 0,
                      minQuantity: values.stockMin ?? 0,
                      location: values.stockLocation,
                    }
                  : null,
              }),
            );
          }
          setOpen(false);
        } catch (error) {
          const message = inventoryErrorMessage(t, error);
          if (message) throw new FormSubmitError(message);
          throw error;
        }
      }}
    >
      {({ control, watch, setValue }) => (
        <>
          <div className="grid items-start gap-4 sm:grid-cols-2">
            <div className="sm:col-span-2">
              <TextField
                control={control}
                name="name"
                label={t("inventory.articles.name")}
                required
                maxLength={100}
              />
            </div>
            <SelectField
              control={control}
              name="categoryId"
              label={t("inventory.articles.category")}
              required
              loading={categories.isPending}
              onRetry={
                categories.isError &&
                !categories.data &&
                (() => void categories.refetch())
              }
              placeholder={t("inventory.articles.categoryPlaceholder")}
              options={(categories.data ?? []).map((category) => ({
                value: String(category.id),
                label: category.name,
              }))}
              description={
                categories.data?.length === 0 ? (
                  <Link href="/dashboard/categories" className="underline">
                    {t("inventory.articles.noCategories")}
                  </Link>
                ) : undefined
              }
            />
            <SelectField
              control={control}
              name="unit"
              label={t("inventory.articles.unit")}
              required
              options={Object.values(Unit).map((unit) => ({
                value: unit,
                label: t(`common.unitNames.${unit}`),
              }))}
            />
            <TextField
              control={control}
              name="manufacturer"
              label={t("inventory.articles.manufacturer")}
              maxLength={VARCHAR_MAX}
            />
            <TextField
              control={control}
              name="manufacturerNumber"
              label={t("inventory.articles.manufacturerNumber")}
              maxLength={VARCHAR_MAX}
            />
            <TextField
              control={control}
              name="supplier"
              label={t("inventory.articles.supplier")}
              maxLength={VARCHAR_MAX}
            />
            <TextField
              control={control}
              name="orderUrl"
              type="url"
              label={t("inventory.articles.orderUrl")}
              placeholder="https://"
              maxLength={URL_MAX}
              readOnly={demo}
              description={demo ? t("demo.disabled") : undefined}
            />
            <div className="sm:col-span-2">
              <TextareaField
                control={control}
                name="compatibleWith"
                label={t("inventory.articles.compatibleWith")}
                placeholder={t("inventory.articles.compatibleWithPlaceholder")}
                description={t("inventory.articles.compatibleWithHint")}
                maxLength={DESCRIPTION_MAX}
              />
            </div>
            <div className="sm:col-span-2">
              <TextareaField
                control={control}
                name="description"
                label={t("inventory.articles.description")}
                maxLength={DESCRIPTION_MAX}
              />
            </div>
          </div>

          <ImageInput
            value={watch("image")}
            onChange={(image) =>
              setValue("image", image, { shouldDirty: true })
            }
            disabled={demo}
          />
          {demo && (
            <p className="text-muted-foreground -mt-2 text-xs">
              {t("demo.disabled")}
            </p>
          )}

          {!editing && (
            <fieldset className="grid items-start gap-4 rounded-lg border p-4 sm:grid-cols-2">
              <legend className="px-1 text-sm font-medium">
                {t("inventory.articles.initialStock")}
              </legend>
              <p className="text-muted-foreground -mt-2 text-xs sm:col-span-2">
                {t("inventory.articles.initialStockHint")}
              </p>
              <div className="sm:col-span-2">
                <SelectField
                  control={control}
                  name="stockWarehouseId"
                  label={t("inventory.warehouse")}
                  placeholder={t("inventory.articles.noInitialStock")}
                  loading={warehouses.isPending}
                  onRetry={
                    warehouses.isError &&
                    !warehouses.data &&
                    (() => void warehouses.refetch())
                  }
                  options={[
                    {
                      value: "0",
                      label: t("inventory.articles.noInitialStock"),
                    },
                    ...bookable.map((warehouse) => ({
                      value: String(warehouse.id),
                      label: warehouse.name,
                    })),
                  ]}
                />
              </div>
              {Number(watch("stockWarehouseId")) > 0 && (
                <>
                  <NumberField
                    control={control}
                    name="stockQuantity"
                    label={t("inventory.articles.countedQuantity")}
                    min={0}
                    max={QUANTITY_MAX}
                  />
                  <NumberField
                    control={control}
                    name="stockMin"
                    label={t("inventory.stock.minQuantity")}
                    min={0}
                    max={QUANTITY_MAX}
                  />
                  <div className="sm:col-span-2">
                    <TextField
                      control={control}
                      name="stockLocation"
                      label={t("inventory.stock.location")}
                      placeholder={t("inventory.stock.locationPlaceholder")}
                      maxLength={VARCHAR_MAX}
                    />
                  </div>
                </>
              )}
              {initialCode && (
                <p className="text-muted-foreground text-xs sm:col-span-2">
                  {t("inventory.articles.keepsCode", { code: initialCode })}
                </p>
              )}
            </fieldset>
          )}
        </>
      )}
    </FormDialog>
  );
}

function ImageInput({
  value,
  onChange,
  disabled = false,
}: {
  value: string | null;
  onChange: (value: string | null) => void;
  disabled?: boolean;
}) {
  const t = useTranslations("inventory.articles");
  const inputId = React.useId();
  const [error, setError] = React.useState(false);

  return (
    <div className="flex items-center gap-4">
      {value ? (
        // eslint-disable-next-line @next/next/no-img-element -- data URL
        <img
          src={value}
          alt=""
          className="size-20 rounded-lg border object-cover"
        />
      ) : (
        <div
          aria-hidden="true"
          className="bg-muted text-muted-foreground grid size-20 place-items-center rounded-lg"
        >
          <IconPhoto className="size-7" />
        </div>
      )}
      <div className="flex flex-col gap-1.5">
        <Label htmlFor={inputId}>{t("image")}</Label>
        <div className="flex gap-2">
          <input
            id={inputId}
            type="file"
            accept="image/png,image/jpeg,image/webp"
            capture="environment"
            disabled={disabled}
            className="file:bg-muted file:text-foreground text-muted-foreground max-w-56 text-sm file:mr-3 file:rounded-md file:border-0 file:px-3 file:py-1.5 file:text-sm disabled:opacity-50"
            onChange={(event) => {
              const file = event.target.files?.[0];
              event.target.value = "";
              if (!file) return;
              setError(false);
              downscaleImage(file)
                .then(onChange)
                .catch(() => setError(true));
            }}
          />
          {value && !disabled && (
            <Button
              type="button"
              variant="ghost"
              size="icon"
              aria-label={t("removeImage")}
              title={t("removeImage")}
              onClick={() => onChange(null)}
            >
              <IconTrash />
            </Button>
          )}
        </div>
        {error && (
          <p role="alert" className="text-destructive text-xs">
            {t("imageError")}
          </p>
        )}
      </div>
    </div>
  );
}
