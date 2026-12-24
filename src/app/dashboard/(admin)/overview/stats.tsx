"use client";

import type { ReactNode } from "react";
import { useTranslations } from "next-intl";
import {
  IconAlertTriangle,
  IconBuildingWarehouse,
  IconCircleCheck,
  IconLogin,
  IconUserCheck,
  IconUsers,
} from "@tabler/icons-react";
import type { Role } from "@prisma/client";
import { api, type RouterOutputs } from "~/trpc/react";
import { Skeleton } from "~/components/ui/skeleton";
import { DataView } from "~/components/states/data-view";
import { TextSkeleton } from "~/components/states/skeletons";
import { CompactNumber } from "~/components/inventory/format";
import { beautifyRole, cn } from "~/lib/utils";
import { Panel, PanelTitle } from "~/app/dashboard/(admin)/overview/section";

type Stats = RouterOutputs["admin"]["stats"];

/** Failed sign-ins per day above which the dashboard raises a hint. */
const FAILED_LOGIN_THRESHOLD = 10;

export function AdminStats() {
  const t = useTranslations();
  const stats = api.admin.stats.useQuery();

  return (
    <DataView
      query={stats}
      errorTitle={t("errors.load.summary")}
      errorClassName="bg-card rounded-xl"
      skeleton={
        <div className="flex flex-col gap-4" aria-busy="true">
          <KpiGrid />
          <div className="grid items-start gap-4 lg:grid-cols-2">
            <Panel>
              <PanelTitle>{t("admin.health.title")}</PanelTitle>
              <div className="mt-3">
                <TextSkeleton className="w-56" />
              </div>
            </Panel>
            <Panel className="flex flex-col gap-4">
              <PanelTitle>{t("admin.users.title")}</PanelTitle>
              <div className="flex flex-col gap-3.5">
                {Array.from({ length: 5 }, (_, index) => (
                  <TextSkeleton key={index} className="w-full" />
                ))}
              </div>
            </Panel>
          </div>
        </div>
      }
    >
      {(data) => (
        <div className="flex flex-col gap-4">
          <KpiGrid stats={data} />
          <div className="grid items-start gap-4 lg:grid-cols-2">
            <Attention stats={data} />
            <UsersPanel stats={data} />
          </div>
        </div>
      )}
    </DataView>
  );
}

function Kpi({
  icon,
  label,
  value,
  hint,
  tone,
}: {
  icon: ReactNode;
  label: string;
  /** Both undefined while they load. */
  value: number | undefined;
  hint: string | undefined;
  tone?: "warning";
}) {
  return (
    <div className="bg-card flex flex-col rounded-xl border p-4">
      <div className="text-muted-foreground flex items-center gap-2 text-sm [&_svg]:size-4">
        <span aria-hidden="true">{icon}</span>
        {label}
      </div>
      <div className="font-display mt-2 text-2xl font-semibold tracking-tight tabular-nums sm:text-3xl">
        {value === undefined ? (
          <div className="flex h-8 items-center sm:h-9">
            <Skeleton className="h-6 w-14" />
          </div>
        ) : (
          <CompactNumber value={value} />
        )}
      </div>
      <div
        className={cn(
          "mt-1 text-xs",
          tone === "warning"
            ? "text-signal-foreground font-medium"
            : "text-muted-foreground",
        )}
      >
        {hint ?? <TextSkeleton size="xs" className="w-20" />}
      </div>
    </div>
  );
}

function KpiGrid({ stats }: { stats?: Stats }) {
  const t = useTranslations();

  return (
    <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
      <Kpi
        icon={<IconUsers />}
        label={t("admin.kpi.users")}
        value={stats?.users.total}
        hint={stats && t("admin.kpi.usersHint", { count: stats.users.new })}
      />
      <Kpi
        icon={<IconUserCheck />}
        label={t("admin.kpi.activeUsers")}
        value={stats?.users.active}
        hint={t("admin.kpi.activeUsersHint")}
      />
      <Kpi
        icon={<IconBuildingWarehouse />}
        label={t("admin.kpi.warehouses")}
        value={stats?.warehouses.active}
        hint={
          stats &&
          t("admin.kpi.warehousesHint", { count: stats.warehouses.archived })
        }
      />
      <Kpi
        icon={<IconLogin />}
        label={t("admin.kpi.logins")}
        value={stats?.logins.succeeded}
        hint={
          stats && t("admin.kpi.loginsHint", { count: stats.logins.failed })
        }
        tone={stats?.logins.failed ? "warning" : undefined}
      />
    </div>
  );
}

function Attention({ stats }: { stats: Stats }) {
  const t = useTranslations();

  const issues: string[] = [];
  if (stats.logins.failed >= FAILED_LOGIN_THRESHOLD) {
    issues.push(t("admin.health.failedLogins", { count: stats.logins.failed }));
  }
  for (const method of stats.authMethods) {
    if (method.type !== "LOCAL" && method.securityType === "NONE") {
      issues.push(t("admin.health.unencrypted", { name: method.description }));
    }
  }
  if (stats.users.byRole.ADMINISTRATOR === 1) {
    issues.push(t("admin.health.singleAdmin"));
  }

  return (
    <Panel>
      <PanelTitle>{t("admin.health.title")}</PanelTitle>
      {issues.length === 0 ? (
        <p className="text-muted-foreground mt-3 flex items-center gap-2 text-sm">
          <IconCircleCheck
            aria-hidden="true"
            className="text-primary size-4 shrink-0"
          />
          {t("admin.health.allGood")}
        </p>
      ) : (
        <ul className="mt-3 flex flex-col gap-2.5">
          {issues.map((issue) => (
            <li key={issue} className="flex gap-2 text-sm">
              <IconAlertTriangle
                aria-hidden="true"
                className="text-signal mt-0.5 size-4 shrink-0"
              />
              <span className="min-w-0 wrap-anywhere">{issue}</span>
            </li>
          ))}
        </ul>
      )}
    </Panel>
  );
}

const ROLES: Role[] = ["ADMINISTRATOR", "OPERATOR", "USER"];

function UsersPanel({ stats }: { stats: Stats }) {
  const t = useTranslations();
  const total = Math.max(1, stats.users.total);

  return (
    <Panel className="flex flex-col gap-4">
      <PanelTitle>{t("admin.users.title")}</PanelTitle>

      <div>
        <h4 className="text-muted-foreground mb-2 text-xs font-medium tracking-wide uppercase">
          {t("admin.users.byRole")}
        </h4>
        <ul className="flex flex-col gap-2">
          {ROLES.map((role) => {
            const count = stats.users.byRole[role];
            return (
              <li key={role} className="text-sm">
                <div className="flex justify-between gap-2">
                  <span>{beautifyRole(t, role)}</span>
                  <span className="text-muted-foreground tabular-nums">
                    {count}
                  </span>
                </div>
                <div className="bg-foreground/10 mt-1 h-1.5 overflow-hidden rounded-full">
                  <div
                    className="bg-primary h-full rounded-full"
                    style={{ width: `${(count / total) * 100}%` }}
                  />
                </div>
              </li>
            );
          })}
        </ul>
      </div>

      <div>
        <h4 className="text-muted-foreground mb-2 text-xs font-medium tracking-wide uppercase">
          {t("admin.users.authMethods")}
        </h4>
        <ul className="divide-y text-sm">
          {stats.authMethods.map((method) => (
            <li
              key={method.id}
              className="flex items-center justify-between gap-3 py-1.5"
            >
              <span className="flex min-w-0 items-center gap-2">
                <span className="truncate" title={method.description}>
                  {method.description}
                </span>
                <span className="bg-muted text-muted-foreground shrink-0 rounded px-1.5 py-0.5 text-[11px] font-medium">
                  {method.type}
                </span>
                {method.type !== "LOCAL" && method.securityType === "NONE" && (
                  <span className="bg-signal-soft text-signal-foreground shrink-0 rounded px-1.5 py-0.5 text-[11px] font-medium">
                    {t("admin.users.unencrypted")}
                  </span>
                )}
              </span>
              <span className="text-muted-foreground shrink-0 tabular-nums">
                {t("admin.users.count", { count: method.users })}
              </span>
            </li>
          ))}
        </ul>
      </div>
    </Panel>
  );
}
