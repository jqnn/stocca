"use client";

import * as React from "react";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { IconDownload, IconHistory } from "@tabler/icons-react";
import { BookingType } from "@prisma/client";
import { api } from "~/trpc/react";
import { useSession } from "~/context/SessionProvider";
import { PageHeader } from "~/components/ui/site-header";
import { Button } from "~/components/ui/button";
import { EmptyState } from "~/components/ui/empty-state";
import { NoResults } from "~/components/states/no-results";
import { Input } from "~/components/ui/input";
import { Label } from "~/components/ui/label";
import { Switch } from "~/components/ui/switch";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "~/components/ui/select";
import { WarehouseSelect } from "~/components/inventory/warehouse-select";
import { JournalList } from "~/components/inventory/journal-list";
import { isEnumValue } from "~/lib/enum";
import { useDebounced } from "~/hooks/use-debounced";
import { SearchInput } from "~/components/inventory/search-input";

export function BookingsView() {
  const t = useTranslations();
  const { data: session } = useSession();
  const warehouses = api.warehouse.list.useQuery({ includeArchived: true });
  const [warehouseId, setWarehouseId] = React.useState<number | null>(null);
  const [type, setType] = React.useState<BookingType | null>(null);
  const [from, setFrom] = React.useState("");
  const [to, setTo] = React.useState("");
  const [mine, setMine] = React.useState(false);
  const [search, setSearch] = React.useState("");
  const debouncedSearch = useDebounced(search.trim());

  const userId = mine && session ? Number(session.user.id) : null;
  const filter = {
    warehouseId,
    type,
    userId,
    search: debouncedSearch || null,
    from: from || null,
    to: to || null,
  };
  const exportUrl = `/api/export/bookings?${new URLSearchParams(
    Object.entries(filter).flatMap(([key, value]) =>
      value === null ? [] : [[key, String(value)]],
    ),
  ).toString()}`;

  return (
    <>
      <PageHeader
        title={t("common.sidebar.bookings")}
        description={t("inventory.journal.description")}
        actions={
          <Button variant="outline" asChild>
            <a href={exportUrl} download>
              <IconDownload aria-hidden="true" />
              {t("inventory.journal.export")}
            </a>
          </Button>
        }
      />

      <div className="mb-4 flex flex-col gap-3 lg:flex-row lg:flex-wrap lg:items-end">
        <WarehouseSelect
          warehouses={warehouses.data ?? []}
          value={warehouseId}
          onChange={setWarehouseId}
          all
        />
        <Select
          value={type ?? "all"}
          onValueChange={(value) =>
            setType(isEnumValue(BookingType, value) ? value : null)
          }
        >
          <SelectTrigger
            className="w-full sm:w-48"
            aria-label={t("common.type")}
          >
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">
              {t("inventory.journal.allTypes")}
            </SelectItem>
            {Object.values(BookingType).map((value) => (
              <SelectItem key={value} value={value}>
                {t(`common.bookingTypes.${value}`)}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <div className="flex items-end gap-2">
          <div className="grid gap-1">
            <Label htmlFor="journal-from" className="text-xs">
              {t("inventory.journal.from")}
            </Label>
            <Input
              id="journal-from"
              type="date"
              value={from}
              onChange={(event) => setFrom(event.target.value)}
              className="w-40"
            />
          </div>
          <div className="grid gap-1">
            <Label htmlFor="journal-to" className="text-xs">
              {t("inventory.journal.to")}
            </Label>
            <Input
              id="journal-to"
              type="date"
              value={to}
              onChange={(event) => setTo(event.target.value)}
              className="w-40"
            />
          </div>
        </div>
        <SearchInput
          value={search}
          onChange={setSearch}
          placeholder={t("inventory.journal.searchPlaceholder")}
        />
        <Label className="h-9 gap-2 text-sm font-normal lg:ml-auto">
          <Switch checked={mine} onCheckedChange={setMine} />
          {t("inventory.journal.onlyMine")}
        </Label>
      </div>

      <JournalList
        filter={filter}
        empty={
          Object.values(filter).some((value) => value !== null) ? (
            <NoResults
              query={debouncedSearch}
              onClear={() => {
                setWarehouseId(null);
                setType(null);
                setFrom("");
                setTo("");
                setMine(false);
                setSearch("");
              }}
            />
          ) : (
            <EmptyState
              icon={<IconHistory />}
              title={t("inventory.journal.empty")}
              description={t("inventory.journal.emptyHint")}
              action={
                <Button asChild>
                  <Link href="/dashboard/scan">
                    {t("inventory.journal.openScan")}
                  </Link>
                </Button>
              }
            />
          )
        }
      />
    </>
  );
}
