"use client";

import * as React from "react";
import { type ColumnDef } from "@tanstack/react-table";

import { api, type RouterOutputs } from "~/trpc/react";
import CreateAuthenticationMethodDialog from "~/app/dashboard/(admin)/authentication/(dialogs)/create-auth-method";
import { DataTable } from "~/components/table/data-table";
import { ConfirmDeleteDialog } from "~/components/dialogs/delete-dialog";
import { textColumn, dataColumn } from "~/components/table/table";
import TableActions from "~/components/table/table-actions";
import { useTranslations } from "next-intl";

type AuthMethodRow = RouterOutputs["authMethod"]["findAll"][number];

export default function AuthenticationMethodsTable() {
  const t = useTranslations();
  const utils = api.useUtils();
  const [createOpen, setCreateOpen] = React.useState<boolean>(false);
  const [deleteId, setDeleteId] = React.useState<number | null>(null);
  const methods = api.authMethod.findAll.useQuery();
  const deleteMutation = api.authMethod.delete.useMutation();

  const columns = React.useMemo<ColumnDef<AuthMethodRow>[]>(
    () => [
      textColumn("description", t("common.description")),
      textColumn("type", t("common.type")),
      dataColumn(t("common.user"), (method) => String(method._count.User)),
      TableActions(
        t("common.table.actions"),
        null,
        (id) => setDeleteId(id),
        (value) => value.description == "local",
      ),
    ],
    [t],
  );

  return (
    <DataTable
      query={methods}
      errorTitle={t("errors.load.authMethods")}
      skeleton={[
        { width: "w-32" },
        { width: "w-14" },
        { width: "w-6" },
        { shape: "icon", width: "w-9", align: "right" },
      ]}
      columns={columns}
      title={t("common.sidebar.authMethods")}
      description={t("user.admin.authMethods")}
      onButtonClick={() => setCreateOpen(true)}
    >
      {createOpen && (
        <CreateAuthenticationMethodDialog
          open={createOpen}
          setOpen={setCreateOpen}
          onCreate={() => {
            void utils.authMethod.findAll.invalidate();
          }}
        />
      )}

      {deleteId !== null && (
        <ConfirmDeleteDialog
          open={true}
          setOpen={(value) => {
            if (value) return;
            setDeleteId(null);
          }}
          data={{ id: deleteId }}
          onDelete={() => {
            utils.authMethod.findAll.setData(undefined, (old) =>
              old?.filter((item) => item.id !== deleteId),
            );
          }}
          mutation={deleteMutation}
        />
      )}
    </DataTable>
  );
}
