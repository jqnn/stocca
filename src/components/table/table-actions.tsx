import { IconEdit, IconTrash } from "@tabler/icons-react";
import * as React from "react";
import { useTranslations } from "next-intl";
import type { TableCellContext, TableColumn } from "~/components/table/columns";
import { Button } from "~/components/ui/button";

interface RowData {
  id: number;
}

export interface TableActionLabels {
  /** Accessible name of the edit button. Defaults to the translated "Edit". */
  editLabel?: string;
  /** Accessible name of the delete button. Defaults to the translated "Delete". */
  deleteLabel?: string;
}

export interface TableActionOptions<TData> extends TableActionLabels {
  /** Shows the edit button only for rows that can be edited. */
  canEdit?: (value: TData) => boolean;
  /** Disables only the edit button; overrides `disabled` for it. */
  editDisabled?: (value: TData) => boolean;
  /** Further buttons, shown in front of the others. */
  extra?: (value: TData) => React.ReactNode;
}

function TableActionButtons({
  id,
  isDisabled,
  isEditDisabled = isDisabled,
  onEditClick,
  onDeleteClick,
  editLabel,
  deleteLabel,
  extra,
}: {
  id: number;
  isDisabled: boolean;
  /** Defaults to `isDisabled`. */
  isEditDisabled?: boolean;
  onEditClick?: ((value: number) => void) | null;
  onDeleteClick?: ((value: number) => void) | null;
  extra?: React.ReactNode;
} & TableActionLabels) {
  const t = useTranslations("components.tableActions");
  const edit = editLabel ?? t("edit");
  const remove = deleteLabel ?? t("delete");

  return (
    <div className="flex flex-row justify-end gap-1">
      {extra}
      {onEditClick && (
        <Button
          type="button"
          variant="ghost"
          size="icon"
          aria-label={edit}
          title={edit}
          disabled={isEditDisabled}
          onClick={() => onEditClick(id)}
        >
          <IconEdit aria-hidden="true" />
        </Button>
      )}
      {onDeleteClick && (
        <Button
          type="button"
          variant="ghost"
          size="icon"
          aria-label={remove}
          title={remove}
          disabled={isDisabled}
          onClick={() => onDeleteClick(id)}
        >
          <IconTrash aria-hidden="true" />
        </Button>
      )}
    </div>
  );
}

/**
 * Builds an "actions" column with icon-only, keyboard-accessible edit/delete
 * buttons. `options` can override their (translated) accessible names, limit
 * editing to some rows and add buttons.
 */
export default function TableActions<TData extends RowData>(
  title: string,
  onEditClick?: ((value: number) => void) | null,
  onDeleteClick?: ((value: number) => void) | null,
  disabled?: ((value: TData) => boolean) | null,
  { canEdit, editDisabled, extra, ...labels }: TableActionOptions<TData> = {},
): TableColumn<TData> {
  return {
    id: "actions",
    header: () => <span className="sr-only">{title}</span>,
    cell: ({ row }: TableCellContext<TData>) => {
      const value = row.original;
      if (value === undefined || value === null) {
        return null;
      }

      return (
        <TableActionButtons
          id={value.id ?? 0}
          isDisabled={disabled ? disabled(value) : false}
          isEditDisabled={editDisabled?.(value)}
          onEditClick={!canEdit || canEdit(value) ? onEditClick : null}
          onDeleteClick={onDeleteClick}
          extra={extra?.(value)}
          {...labels}
        />
      );
    },
  };
}
