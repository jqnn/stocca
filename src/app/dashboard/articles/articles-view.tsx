"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useTranslations } from "next-intl";
import { IconPackage, IconPlus, IconPrinter } from "@tabler/icons-react";
import { Role } from "@prisma/client";
import { api } from "~/trpc/react";
import { PageHeader } from "~/components/ui/site-header";
import { Button } from "~/components/ui/button";
import { Checkbox } from "~/components/ui/checkbox";
import { Switch } from "~/components/ui/switch";
import { Label } from "~/components/ui/label";
import { EmptyState } from "~/components/ui/empty-state";
import { ListSkeleton } from "~/components/list-toolbar";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "~/components/table/table";
import { Quantity, StatusPill } from "~/components/inventory/format";
import { SearchInput } from "~/components/inventory/search-input";
import { CategorySelect } from "~/components/inventory/category-select";
import { LabelDialog } from "~/components/inventory/label-dialog";
import { useDebounced } from "~/hooks/use-debounced";
import { ArticleFormDialog } from "~/app/dashboard/articles/article-form-dialog";

export function ArticlesView() {
  const t = useTranslations();
  const router = useRouter();
  const params = useSearchParams();
  const utils = api.useUtils();
  const { data: role } = api.user.getRole.useQuery();
  const canEdit = role !== undefined && role !== Role.USER;

  const [search, setSearch] = React.useState("");
  const [categoryId, setCategoryId] = React.useState<number | null>(null);
  const [unprintedOnly, setUnprintedOnly] = React.useState(false);
  const [includeInactive, setIncludeInactive] = React.useState(false);
  const [selected, setSelected] = React.useState<Set<number>>(new Set());
  const [labelIds, setLabelIds] = React.useState<number[] | null>(null);
  const [createOpen, setCreateOpen] = React.useState(false);
  const [initialCode, setInitialCode] = React.useState<string | null>(null);
  const query = useDebounced(search.trim());

  // `?new=1&code=…` from the scan view opens the create dialog
  React.useEffect(() => {
    if (params.get("new") === "1" && canEdit) {
      setInitialCode(params.get("code"));
      setCreateOpen(true);
      router.replace("/dashboard/articles");
    }
  }, [params, canEdit, router]);

  const { data, status } = api.article.list.useQuery(
    {
      ...(query && { search: query }),
      categoryId,
      unprintedOnly,
      includeInactive,
    },
    { placeholderData: (previous) => previous },
  );
  const articles = data ?? [];
  const allSelected =
    articles.length > 0 &&
    articles.every((article) => selected.has(article.id));

  const toggle = (id: number, on: boolean) =>
    setSelected((current) => {
      const next = new Set(current);
      if (on) next.add(id);
      else next.delete(id);
      return next;
    });

  return (
    <>
      <PageHeader
        title={t("common.sidebar.articles")}
        description={t("inventory.articles.intro")}
        actions={
          <>
            <Button
              variant="outline"
              disabled={selected.size === 0}
              onClick={() => setLabelIds([...selected])}
            >
              <IconPrinter aria-hidden="true" />
              {t("inventory.articles.printSelected", { count: selected.size })}
            </Button>
            {canEdit && (
              <Button
                onClick={() => {
                  setInitialCode(null);
                  setCreateOpen(true);
                }}
              >
                <IconPlus aria-hidden="true" />
                {t("inventory.articles.new")}
              </Button>
            )}
          </>
        }
      />

      <div className="mb-4 flex flex-col gap-3 lg:flex-row lg:items-center">
        <SearchInput
          value={search}
          onChange={setSearch}
          placeholder={t("inventory.articles.search")}
        />
        <CategorySelect value={categoryId} onChange={setCategoryId} />
        <div className="flex flex-wrap items-center gap-4 lg:ml-auto">
          <Label className="gap-2 text-sm font-normal">
            <Switch
              checked={unprintedOnly}
              onCheckedChange={setUnprintedOnly}
            />
            {t("inventory.articles.unprintedOnly")}
          </Label>
          <Label className="gap-2 text-sm font-normal">
            <Switch
              checked={includeInactive}
              onCheckedChange={setIncludeInactive}
            />
            {t("inventory.articles.includeInactive")}
          </Label>
        </div>
      </div>

      {status === "pending" ? (
        <ListSkeleton />
      ) : articles.length === 0 ? (
        <EmptyState
          icon={<IconPackage />}
          title={t("inventory.articles.empty")}
          description={canEdit ? t("inventory.articles.emptyHint") : undefined}
        />
      ) : (
        <div className="overflow-hidden rounded-lg border">
          <Table>
            <TableHeader>
              <TableRow className="hover:bg-transparent">
                <TableHead className="w-10">
                  <Checkbox
                    checked={allSelected}
                    onCheckedChange={(on) =>
                      setSelected(
                        on === true
                          ? new Set(articles.map((article) => article.id))
                          : new Set(),
                      )
                    }
                    aria-label={t("inventory.articles.selectAll")}
                  />
                </TableHead>
                <TableHead>{t("inventory.articles.code")}</TableHead>
                <TableHead>{t("inventory.articles.name")}</TableHead>
                <TableHead>{t("inventory.articles.category")}</TableHead>
                <TableHead className="text-right">
                  {t("inventory.articles.total")}
                </TableHead>
                <TableHead />
              </TableRow>
            </TableHeader>
            <TableBody>
              {articles.map((article) => (
                <TableRow key={article.id}>
                  <TableCell>
                    <Checkbox
                      checked={selected.has(article.id)}
                      onCheckedChange={(on) => toggle(article.id, on === true)}
                      aria-label={t("inventory.articles.select", {
                        name: article.name,
                      })}
                    />
                  </TableCell>
                  <TableCell className="font-mono text-xs">
                    {article.code}
                  </TableCell>
                  <TableCell className="max-w-80 truncate">
                    <Link
                      href={`/dashboard/articles/${article.id}`}
                      className="font-medium hover:underline"
                    >
                      {article.name}
                    </Link>
                    {article.manufacturer && (
                      <span className="text-muted-foreground ml-2 text-xs">
                        {article.manufacturer}
                      </span>
                    )}
                  </TableCell>
                  <TableCell className="text-muted-foreground">
                    {article.category.name}
                  </TableCell>
                  <TableCell className="text-right">
                    <Quantity value={article.total} unit={article.unit} />
                  </TableCell>
                  <TableCell>
                    <div className="flex justify-end gap-1">
                      {!article.active && (
                        <StatusPill tone="muted">
                          {t("inventory.articles.inactive")}
                        </StatusPill>
                      )}
                      {!article.labelPrinted && (
                        <StatusPill tone="info">
                          {t("inventory.articles.labelMissing")}
                        </StatusPill>
                      )}
                    </div>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}

      {createOpen && (
        <ArticleFormDialog
          open={createOpen}
          setOpen={setCreateOpen}
          initialCode={initialCode}
          onSaved={(article) => {
            void utils.article.list.invalidate();
            setLabelIds([article.id]);
          }}
        />
      )}

      {labelIds && (
        <LabelDialog
          open={labelIds !== null}
          setOpen={(open) => !open && setLabelIds(null)}
          articleIds={labelIds}
          onPrinted={() => {
            setSelected(new Set());
            void utils.article.invalidate();
          }}
        />
      )}
    </>
  );
}
