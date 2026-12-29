import {
  type CellContext,
  type ColumnDef,
  tableFeatures,
} from "@tanstack/react-table";

/** The tables only render rows: no sorting, filtering or paging. */
export const TABLE_FEATURES = tableFeatures({});

export type TableColumn<TData extends object> = ColumnDef<
  typeof TABLE_FEATURES,
  TData
>;

export type TableCellContext<TData extends object> = CellContext<
  typeof TABLE_FEATURES,
  TData
>;
