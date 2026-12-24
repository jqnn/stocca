"use client";

import * as React from "react";
import { useTranslations } from "next-intl";
import {
  IconArchive,
  IconArchiveOff,
  IconEdit,
  IconShieldCheck,
} from "@tabler/icons-react";
import { WarehouseRole } from "@prisma/client";
import { api, type RouterOutputs } from "~/trpc/react";
import { EntityTitle, PageHeader } from "~/components/ui/site-header";
import { Button } from "~/components/ui/button";
import { DataView } from "~/components/states/data-view";
import { NoResults } from "~/components/states/no-results";
import { RowsSkeleton } from "~/components/states/skeletons";
import { DetailView } from "~/components/states/detail-view";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "~/components/ui/select";
import { matchesQuery } from "~/components/list-toolbar";
import { StatusPill } from "~/components/inventory/format";
import { SearchInput } from "~/components/inventory/search-input";
import { ConfirmDialog } from "~/components/inventory/confirm-dialog";
import { showInventoryError } from "~/components/inventory/errors";
import { UserAvatar } from "~/components/user-avatar";
import { isEnumValue } from "~/lib/enum";
import { beautifyWarehouseRole } from "~/lib/utils";
import { WarehouseFormDialog } from "~/app/dashboard/warehouses/warehouse-form-dialog";

const ROLES = [
  WarehouseRole.MANAGER,
  WarehouseRole.STAFF,
  WarehouseRole.READER,
] as const;

export function WarehouseDetail({ id }: { id: number }) {
  const t = useTranslations();
  const query = api.warehouse.get.useQuery({ id });

  return (
    <DetailView
      query={query}
      back={{
        href: "/dashboard/warehouses",
        label: t("common.sidebar.warehouses"),
      }}
      errorTitle={t("errors.load.warehouse")}
    >
      {(data) => <LoadedWarehouse warehouse={data} />}
    </DetailView>
  );
}

function LoadedWarehouse({
  warehouse,
}: {
  warehouse: RouterOutputs["warehouse"]["get"];
}) {
  const { id } = warehouse;
  const t = useTranslations();
  const utils = api.useUtils();
  const members = api.warehouse.members.useQuery({ id });
  const setRole = api.warehouse.setMemberRole.useMutation();
  const setArchived = api.warehouse.setArchived.useMutation();
  const [search, setSearch] = React.useState("");
  const [editOpen, setEditOpen] = React.useState(false);
  const [archiveOpen, setArchiveOpen] = React.useState(false);

  const manager = warehouse.role === WarehouseRole.MANAGER;

  const changeRole = (userId: number, role: WarehouseRole) => {
    const previous = utils.warehouse.members.getData({ id });
    utils.warehouse.members.setData({ id }, (old) =>
      old?.map((member) =>
        member.id === userId ? { ...member, role } : member,
      ),
    );
    setRole.mutate(
      { warehouseId: id, userId, role },
      {
        onSuccess: () => {
          void utils.warehouse.list.invalidate();
          void utils.warehouse.get.invalidate({ id });
        },
        onError: (error) => {
          utils.warehouse.members.setData({ id }, previous);
          showInventoryError(t, error);
        },
      },
    );
  };

  const visible = (members.data ?? []).filter((member) =>
    matchesQuery(search, member.userName, member.displayName),
  );

  return (
    <>
      <PageHeader
        back={{
          href: "/dashboard/warehouses",
          label: t("common.sidebar.warehouses"),
        }}
        title={
          <EntityTitle name={warehouse.name}>
            {warehouse.archived && (
              <StatusPill tone="muted">
                {t("inventory.warehouses.archived")}
              </StatusPill>
            )}
          </EntityTitle>
        }
        description={
          warehouse.description ??
          t("inventory.warehouses.yourRole", {
            role: beautifyWarehouseRole(t, warehouse.role),
          })
        }
        actions={
          manager && (
            <>
              <Button variant="outline" onClick={() => setEditOpen(true)}>
                <IconEdit aria-hidden="true" />
                {t("common.edit")}
              </Button>
              <Button variant="ghost" onClick={() => setArchiveOpen(true)}>
                {warehouse.archived ? (
                  <IconArchiveOff aria-hidden="true" />
                ) : (
                  <IconArchive aria-hidden="true" />
                )}
                {t(
                  warehouse.archived
                    ? "inventory.warehouses.restore"
                    : "inventory.warehouses.archive",
                )}
              </Button>
            </>
          )
        }
      />

      <section
        aria-labelledby="members-heading"
        className="flex flex-col gap-3"
      >
        <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
          <div className="flex-1">
            <h2
              id="members-heading"
              className="font-display text-lg font-semibold"
            >
              {t("inventory.warehouses.members")}
            </h2>
            <p className="text-muted-foreground text-sm">
              {t("inventory.warehouses.membersHint")}
            </p>
          </div>
          <SearchInput
            value={search}
            onChange={setSearch}
            placeholder={t("inventory.warehouses.searchUsers")}
          />
        </div>

        <DataView
          query={members}
          errorTitle={t("errors.load.members")}
          skeleton={
            <RowsSkeleton
              rowClassName="px-4 py-2.5"
              leading="size-8 rounded-full"
              sub
              trailing="w-36"
            />
          }
          isEmpty={() => visible.length === 0}
          empty={<NoResults query={search} onClear={() => setSearch("")} />}
        >
          {() => (
            <ul className="divide-y rounded-lg border">
              {visible.map((member) => {
                const name = member.displayName ?? member.userName;
                return (
                  <li
                    key={member.id}
                    className="flex items-center gap-3 px-4 py-2.5"
                  >
                    <UserAvatar name={name} image={null} />
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-medium">{name}</p>
                      <p className="text-muted-foreground truncate text-xs">
                        {member.userName}
                      </p>
                    </div>
                    {member.isAdministrator ? (
                      <span
                        className="text-muted-foreground inline-flex items-center gap-1 text-xs"
                        title={t("inventory.warehouses.adminHint")}
                      >
                        <IconShieldCheck
                          className="size-4"
                          aria-hidden="true"
                        />
                        {t("inventory.warehouses.adminManager")}
                      </span>
                    ) : manager ? (
                      <Select
                        value={member.role}
                        onValueChange={(value) => {
                          if (isEnumValue(WarehouseRole, value)) {
                            changeRole(member.id, value);
                          }
                        }}
                      >
                        <SelectTrigger
                          size="sm"
                          className="w-36"
                          aria-label={t("inventory.warehouses.roleOf", {
                            name,
                          })}
                        >
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          {ROLES.map((role) => (
                            <SelectItem key={role} value={role}>
                              {beautifyWarehouseRole(t, role)}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    ) : (
                      <StatusPill
                        tone={member.role === "READER" ? "muted" : "info"}
                      >
                        {beautifyWarehouseRole(t, member.role)}
                      </StatusPill>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </DataView>
      </section>

      {editOpen && (
        <WarehouseFormDialog
          open={editOpen}
          setOpen={setEditOpen}
          warehouse={warehouse}
          onSaved={() => void utils.warehouse.invalidate()}
        />
      )}
      {archiveOpen && (
        <ConfirmDialog
          open
          setOpen={setArchiveOpen}
          title={t(
            warehouse.archived
              ? "inventory.warehouses.restoreTitle"
              : "inventory.warehouses.archiveTitle",
          )}
          description={t(
            warehouse.archived
              ? "inventory.warehouses.restoreDescription"
              : "inventory.warehouses.archiveDescription",
          )}
          confirmLabel={t(
            warehouse.archived
              ? "inventory.warehouses.restore"
              : "inventory.warehouses.archive",
          )}
          onConfirm={async () => {
            await setArchived.mutateAsync({
              id,
              archived: !warehouse.archived,
            });
            await utils.warehouse.invalidate();
            void utils.profile.get.invalidate();
          }}
        />
      )}
    </>
  );
}
