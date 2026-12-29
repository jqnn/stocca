"use client";

import * as React from "react";

import { api, type RouterOutputs } from "~/trpc/react";
import { IconPlugConnected } from "@tabler/icons-react";
import CreateAuthenticationMethodDialog from "~/app/dashboard/(admin)/authentication/(dialogs)/create-auth-method";
import EditAuthenticationMethodDialog from "~/app/dashboard/(admin)/authentication/(dialogs)/edit-auth-method";
import TestAuthenticationMethodDialog from "~/app/dashboard/(admin)/authentication/(dialogs)/test-auth-method";
import { Button } from "~/components/ui/button";
import { DataTable } from "~/components/table/data-table";
import { ConfirmDeleteDialog } from "~/components/dialogs/delete-dialog";
import type { TableColumn } from "~/components/table/columns";
import { textColumn, dataColumn } from "~/components/table/table";
import TableActions from "~/components/table/table-actions";
import { useTranslations } from "next-intl";

type AuthMethodRow = RouterOutputs["authMethod"]["findAll"][number];

export default function AuthenticationMethodsTable() {
  const t = useTranslations();
  const utils = api.useUtils();
  const [createOpen, setCreateOpen] = React.useState<boolean>(false);
  const [deleteId, setDeleteId] = React.useState<number | null>(null);
  const [editId, setEditId] = React.useState<number | null>(null);
  const [tested, setTested] = React.useState<{
    id: number;
    description: string;
  } | null>(null);
  const methods = api.authMethod.findAll.useQuery();
  const deleteMutation = api.authMethod.delete.useMutation();

  const columns = React.useMemo<TableColumn<AuthMethodRow>[]>(
    () => [
      textColumn("description", t("common.description")),
      textColumn("type", t("common.type")),
      dataColumn(t("common.user"), (method) => String(method._count.User)),
      TableActions<AuthMethodRow>(
        t("common.table.actions"),
        setEditId,
        (id) => setDeleteId(id),
        (value) => value.description == "local",
        {
          // there is nothing to set up for local accounts
          canEdit: (value) => value.type !== "LOCAL",
          extra: (value) =>
            value.type !== "LOCAL" && (
              <Button
                type="button"
                variant="ghost"
                size="icon"
                aria-label={t("admin.authMethods.test")}
                title={t("admin.authMethods.test")}
                onClick={() => setTested(value)}
              >
                <IconPlugConnected aria-hidden="true" />
              </Button>
            ),
        },
      ),
    ],
    [t],
  );

  const edited = methods.data?.find((method) => method.id === editId);
  // a mistake in the settings would otherwise only show at the next sign-in
  const reloadAndTest = (method: { id: number; description: string }) => {
    void utils.authMethod.findAll.invalidate();
    if (methods.data) setTested(method);
  };

  return (
    <DataTable
      query={methods}
      errorTitle={t("errors.load.authMethods")}
      skeleton={[
        { width: "w-32" },
        { width: "w-14" },
        { width: "w-6" },
        { shape: "icon", width: "w-29", align: "right" },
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
          onCreate={reloadAndTest}
        />
      )}

      {edited && (
        <EditAuthenticationMethodDialog
          method={edited}
          setOpen={(open) => !open && setEditId(null)}
          onSaved={reloadAndTest}
        />
      )}

      {tested && (
        <TestAuthenticationMethodDialog
          method={tested}
          setOpen={(open) => !open && setTested(null)}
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
