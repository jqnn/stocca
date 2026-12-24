"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { z } from "zod";
import { IconPackages, IconPlus } from "@tabler/icons-react";
import { Role } from "@prisma/client";
import { api, type RouterOutputs } from "~/trpc/react";
import { PageHeader } from "~/components/ui/site-header";
import { Button } from "~/components/ui/button";
import { Label } from "~/components/ui/label";
import { Switch } from "~/components/ui/switch";
import { EmptyState } from "~/components/ui/empty-state";
import { DataView } from "~/components/states/data-view";
import { TableSkeleton } from "~/components/states/skeletons";
import { NoResults } from "~/components/states/no-results";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "~/components/table/table";
import { FormDialog } from "~/components/forms/form-dialog";
import { TextField } from "~/components/forms/text-field";
import { TextareaField } from "~/components/forms/textarea-field";
import { StatusPill } from "~/components/inventory/format";
import { SearchInput } from "~/components/inventory/search-input";
import { useDebounced } from "~/hooks/use-debounced";
import { NAME_MAX } from "~/lib/validators/limits";

export function KitsView() {
  const t = useTranslations();
  const router = useRouter();
  const { data: role } = api.user.getRole.useQuery();
  const [search, setSearch] = React.useState("");
  const [includeInactive, setIncludeInactive] = React.useState(false);
  const [createOpen, setCreateOpen] = React.useState(false);
  const query = useDebounced(search.trim());
  const list = api.kit.list.useQuery(
    { search: query || undefined, includeInactive },
    { placeholderData: (previous) => previous },
  );
  const canEdit = role !== undefined && role !== Role.USER;

  const head = (
    <TableRow className="hover:bg-transparent">
      <TableHead>{t("inventory.articles.name")}</TableHead>
      <TableHead>{t("inventory.articles.code")}</TableHead>
      <TableHead className="text-right">
        {t("inventory.kits.articleCount")}
      </TableHead>
      <TableHead />
    </TableRow>
  );

  return (
    <>
      <PageHeader
        title={t("common.sidebar.kits")}
        description={t("inventory.kits.description")}
        actions={
          canEdit && (
            <Button onClick={() => setCreateOpen(true)}>
              <IconPlus aria-hidden="true" />
              {t("inventory.kits.new")}
            </Button>
          )
        }
      />
      <div className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-center">
        <SearchInput
          value={search}
          onChange={setSearch}
          placeholder={t("inventory.kits.search")}
        />
        <Label className="h-9 gap-2 text-sm font-normal sm:ml-auto">
          <Switch
            checked={includeInactive}
            onCheckedChange={setIncludeInactive}
          />
          {t("inventory.articles.includeInactive")}
        </Label>
      </div>

      <DataView
        query={list}
        errorTitle={t("errors.load.kits")}
        skeleton={
          <TableSkeleton
            head={head}
            cells={[
              { width: "w-48", sub: "w-32" },
              { width: "w-20" },
              { width: "w-6", align: "right" },
              null,
            ]}
          />
        }
        isEmpty={(rows) => rows.length === 0}
        empty={
          query ? (
            <NoResults query={query} onClear={() => setSearch("")} />
          ) : (
            <EmptyState
              icon={<IconPackages />}
              title={t("inventory.kits.empty")}
              description={t("inventory.kits.emptyHint")}
              action={
                canEdit && (
                  <Button onClick={() => setCreateOpen(true)}>
                    <IconPlus aria-hidden="true" />
                    {t("inventory.kits.new")}
                  </Button>
                )
              }
            />
          )
        }
      >
        {(data) => (
          <div className="overflow-hidden rounded-lg border">
            <Table>
              <TableHeader>{head}</TableHeader>
              <TableBody>
                {data.map((kit) => (
                  <TableRow key={kit.id}>
                    <TableCell className="max-w-80">
                      <Link
                        href={`/dashboard/kits/${kit.id}`}
                        className="block truncate font-medium hover:underline"
                        title={kit.name}
                      >
                        {kit.name}
                      </Link>
                      {kit.description && (
                        <div className="text-muted-foreground truncate text-xs">
                          {kit.description}
                        </div>
                      )}
                    </TableCell>
                    <TableCell className="font-mono text-xs">
                      {kit.code}
                    </TableCell>
                    <TableCell className="text-right tabular-nums">
                      {kit._count.items}
                    </TableCell>
                    <TableCell className="text-right">
                      {!kit.active && (
                        <StatusPill tone="muted">
                          {t("inventory.articles.inactive")}
                        </StatusPill>
                      )}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        )}
      </DataView>

      {createOpen && (
        <KitFormDialog
          setOpen={setCreateOpen}
          onSaved={(kit) => router.push(`/dashboard/kits/${kit.id}`)}
        />
      )}
    </>
  );
}

type Kit = RouterOutputs["kit"]["get"];

/** Creates a kit, or edits name and description of `kit`. */
export function KitFormDialog({
  kit,
  setOpen,
  onSaved,
}: {
  kit?: Pick<Kit, "id" | "name" | "description">;
  setOpen: (open: boolean) => void;
  onSaved: (kit: { id: number }) => void;
}) {
  const t = useTranslations();
  const create = api.kit.create.useMutation();
  const update = api.kit.update.useMutation();

  return (
    <FormDialog
      open
      setOpen={setOpen}
      title={t(kit ? "inventory.kits.editTitle" : "inventory.kits.newTitle")}
      description={t("inventory.kits.formDescription")}
      submitLabel={t(kit ? "common.save" : "common.create")}
      schema={z.object({
        name: z.string().trim().min(1).max(NAME_MAX),
        description: z.string().trim().max(2_000),
      })}
      defaultValues={{
        name: kit?.name ?? "",
        description: kit?.description ?? "",
      }}
      onSubmit={async (values) => {
        const saved = kit
          ? await update.mutateAsync({ id: kit.id, ...values })
          : await create.mutateAsync(values);
        onSaved(saved);
        setOpen(false);
      }}
    >
      {({ control }) => (
        <>
          <TextField
            control={control}
            name="name"
            label={t("inventory.articles.name")}
            placeholder={t("inventory.kits.namePlaceholder")}
            required
            maxLength={NAME_MAX}
          />
          <TextareaField
            control={control}
            name="description"
            label={t("inventory.articles.description")}
          />
        </>
      )}
    </FormDialog>
  );
}
