"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useTranslations } from "next-intl";
import {
  IconPackage,
  IconPlus,
  IconPrinter,
  IconRosetteDiscountCheck,
} from "@tabler/icons-react";
import { Role } from "@prisma/client";
import { api } from "~/trpc/react";
import { PageHeader } from "~/components/ui/site-header";
import { Button } from "~/components/ui/button";
import { Checkbox } from "~/components/ui/checkbox";
import { Switch } from "~/components/ui/switch";
import { Label } from "~/components/ui/label";
import { EmptyState } from "~/components/ui/empty-state";
import { DataView } from "~/components/states/data-view";
import { TableSkeleton } from "~/components/states/skeletons";
import { NoResults } from "~/components/states/no-results";
import { LoadMore } from "~/components/states/load-more";
import { showInventoryError } from "~/components/inventory/errors";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "~/components/table/table";
import { Quantity, StatusPill } from "~/components/inventory/format";
import { MatchedDevice } from "~/components/inventory/matched-device";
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

  const filter = {
    ...(query && { search: query }),
    categoryId,
    unprintedOnly,
    includeInactive,
  };
  const list = api.article.page.useInfiniteQuery(filter, {
    getNextPageParam: (page) => page.nextCursor,
    placeholderData: (previous) => previous,
  });
  const articles = list.data?.pages.flatMap((page) => page.rows) ?? [];
  const allSelected =
    articles.length > 0 &&
    articles.every((article) => selected.has(article.id));

  /** Selects every article the filter matches, loaded or not. */
  const selectAll = async () => {
    if (!list.hasNextPage) {
      setSelected(new Set(articles.map((article) => article.id)));
      return;
    }
    try {
      const ids = await utils.article.ids.fetch(filter, { staleTime: 0 });
      setSelected(new Set(ids));
    } catch (error) {
      showInventoryError(t, error);
    }
  };

  const openCreate = () => {
    setInitialCode(null);
    setCreateOpen(true);
  };
  const clearFilters = () => {
    setSearch("");
    setCategoryId(null);
    setUnprintedOnly(false);
  };

  const toggle = (id: number, on: boolean) =>
    setSelected((current) => {
      const next = new Set(current);
      if (on) next.add(id);
      else next.delete(id);
      return next;
    });

  const head = (
    <TableRow className="hover:bg-transparent">
      <TableHead className="w-10">
        <Checkbox
          checked={allSelected}
          onCheckedChange={(on) =>
            on === true ? void selectAll() : setSelected(new Set())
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
  );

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
              <Button onClick={openCreate}>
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

      <DataView
        // a failed "load more" is reported next to its button
        query={{
          ...list,
          error: list.isFetchNextPageError ? null : list.error,
        }}
        errorTitle={t("errors.load.articles")}
        skeleton={
          <TableSkeleton
            head={head}
            cells={[
              { shape: "checkbox", width: "w-4" },
              { width: "w-20" },
              { width: "w-48" },
              { width: "w-24" },
              { width: "w-16", align: "right" },
              null,
            ]}
          />
        }
        isEmpty={() => articles.length === 0}
        empty={
          query || categoryId !== null ? (
            <NoResults query={query} onClear={clearFilters} />
          ) : unprintedOnly ? (
            <EmptyState
              tone="success"
              icon={<IconRosetteDiscountCheck />}
              title={t("inventory.articles.allPrinted")}
              description={t("inventory.articles.allPrintedHint")}
            />
          ) : (
            <EmptyState
              icon={<IconPackage />}
              title={t("inventory.articles.empty")}
              description={t(
                canEdit
                  ? "inventory.articles.emptyHint"
                  : "inventory.articles.emptyAsk",
              )}
              action={
                canEdit && (
                  <Button onClick={openCreate}>
                    <IconPlus aria-hidden="true" />
                    {t("inventory.articles.new")}
                  </Button>
                )
              }
            />
          )
        }
      >
        {() => (
          <div className="flex flex-col gap-3">
            <div className="overflow-hidden rounded-lg border">
              <Table>
                <TableHeader>{head}</TableHeader>
                <TableBody>
                  {articles.map((article) => (
                    <TableRow key={article.id}>
                      <TableCell>
                        <Checkbox
                          checked={selected.has(article.id)}
                          onCheckedChange={(on) =>
                            toggle(article.id, on === true)
                          }
                          aria-label={t("inventory.articles.select", {
                            name: article.name,
                          })}
                        />
                      </TableCell>
                      <TableCell className="font-mono text-xs">
                        {article.code}
                      </TableCell>
                      <TableCell
                        className="max-w-80 truncate"
                        title={article.name}
                      >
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
                        <MatchedDevice article={article} search={query} />
                      </TableCell>
                      <TableCell
                        className="text-muted-foreground max-w-48 truncate"
                        title={article.category.name}
                      >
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
            <LoadMore query={list} label={t("inventory.journal.loadMore")} />
          </div>
        )}
      </DataView>

      {createOpen && (
        <ArticleFormDialog
          open={createOpen}
          setOpen={setCreateOpen}
          initialCode={initialCode}
          onSaved={(article) => {
            void utils.article.page.invalidate();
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
