"use client";

import type { ReactNode } from "react";
import * as React from "react";
import {
  type ColumnDef,
  flexRender,
  getCoreRowModel,
  useReactTable,
} from "@tanstack/react-table";
import { IconPlus } from "@tabler/icons-react";

import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "~/components/table/table";
import { Button } from "~/components/ui/button";
import { PageHeader } from "~/components/ui/site-header";
import { DataView } from "~/components/states/data-view";
import type { QueryLike } from "~/components/states/query-phase";
import {
  type SkeletonCell,
  TableSkeleton,
} from "~/components/states/skeletons";
import { cn } from "~/lib/utils";
import { useTranslations } from "next-intl";

/** One stable reference, or the table would rebuild on every render. */
const NO_ROWS: unknown[] = [];

interface DataTableProps<TData> {
  /** Loads the rows; its loading and error state replace only the table. */
  query: QueryLike<TData[]>;
  errorTitle: string;
  /** One entry per column, shown while the rows load. */
  skeleton: readonly SkeletonCell[];
  columns: ColumnDef<TData>[];
  onButtonClick?: () => void | null;
  buttonText?: string | null;
  /** Renders a page header with this title; the add button sits next to it. */
  title?: string;
  description?: string;
  /** Shown when there are no rows. */
  empty?: ReactNode;
  children?: ReactNode | null;
  className?: string | undefined;
}

export function DataTable<TData>({
  query,
  errorTitle,
  skeleton,
  columns,
  onButtonClick,
  buttonText,
  title,
  description,
  empty,
  children,
  className,
}: DataTableProps<TData>) {
  const t = useTranslations();
  const table = useReactTable({
    data: query.data ?? (NO_ROWS as TData[]),
    columns,
    getCoreRowModel: getCoreRowModel(),
  });

  const head = table.getHeaderGroups().map((headerGroup) => (
    <TableRow key={headerGroup.id} className="hover:bg-transparent">
      {headerGroup.headers.map((header) => (
        <TableHead key={header.id}>
          {header.isPlaceholder
            ? null
            : flexRender(header.column.columnDef.header, header.getContext())}
        </TableHead>
      ))}
    </TableRow>
  ));

  const addButton = onButtonClick ? (
    <Button onClick={onButtonClick}>
      <IconPlus aria-hidden="true" />
      {buttonText ?? t("common.add")}
    </Button>
  ) : null;

  return (
    <div className={cn("w-full", className)}>
      {title ? (
        <PageHeader
          title={title}
          description={description}
          actions={addButton}
        />
      ) : (
        addButton && <div className="flex justify-end pb-4">{addButton}</div>
      )}

      <DataView
        query={query}
        errorTitle={errorTitle}
        skeleton={<TableSkeleton head={head} cells={skeleton} />}
        isEmpty={(rows) => rows.length === 0}
        empty={empty}
      >
        {() => (
          <div className="overflow-hidden rounded-lg border">
            <Table>
              <TableHeader>{head}</TableHeader>
              <TableBody>
                {table.getRowModel().rows.map((row) => (
                  <TableRow key={row.id}>
                    {row.getVisibleCells().map((cell) => (
                      <TableCell key={cell.id}>
                        {flexRender(
                          cell.column.columnDef.cell,
                          cell.getContext(),
                        )}
                      </TableCell>
                    ))}
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        )}
      </DataView>

      {children}
    </div>
  );
}
