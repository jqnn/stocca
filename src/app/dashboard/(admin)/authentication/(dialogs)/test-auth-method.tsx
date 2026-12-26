import * as React from "react";
import { useTranslations } from "next-intl";
import {
  IconAlertTriangle,
  IconCircleCheck,
  IconRefresh,
} from "@tabler/icons-react";
import { api } from "~/trpc/react";
import { Button } from "~/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "~/components/ui/dialog";
import { ErrorState } from "~/components/states/error-state";
import { TextSkeleton } from "~/components/states/skeletons";

/** Checks every controller of an LDAP/AD method and explains what is wrong. */
export default function TestAuthenticationMethodDialog({
  method,
  setOpen,
}: {
  method: { id: number; description: string };
  setOpen: (open: boolean) => void;
}) {
  const t = useTranslations();
  const test = api.authMethod.test.useQuery(
    { id: method.id },
    // always the state of this moment
    { staleTime: 0, gcTime: 0, retry: false },
  );
  const checks = test.data;
  const working = checks?.filter((check) => check.problem === null).length ?? 0;

  return (
    <Dialog open onOpenChange={setOpen}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>
            {t("admin.authMethods.testTitle", { name: method.description })}
          </DialogTitle>
          <DialogDescription role="status">
            {t(
              test.isFetching
                ? "admin.authMethods.testing"
                : !checks
                  ? "admin.authMethods.notTested"
                  : checks.length === 0
                    ? "admin.authMethods.incomplete"
                    : working === checks.length
                      ? "admin.authMethods.allWork"
                      : working > 0
                        ? "admin.authMethods.someWork"
                        : "admin.authMethods.noneWorks",
            )}
          </DialogDescription>
        </DialogHeader>

        {test.isFetching ? (
          <div className="rounded-lg border px-3 py-3" aria-busy="true">
            <TextSkeleton className="w-56" />
          </div>
        ) : test.error ? (
          <ErrorState
            title={t("errors.load.authMethodTest")}
            error={test.error}
            className="py-6"
          />
        ) : (
          checks &&
          checks.length > 0 && (
            <ul className="divide-y rounded-lg border">
              {checks.map((check) => (
                <li
                  key={check.url}
                  className="flex items-start gap-3 px-3 py-2.5 text-sm"
                >
                  {check.problem ? (
                    <IconAlertTriangle
                      className="text-destructive mt-0.5 size-4 shrink-0"
                      aria-hidden="true"
                    />
                  ) : (
                    <IconCircleCheck
                      className="mt-0.5 size-4 shrink-0 text-emerald-600 dark:text-emerald-400"
                      aria-hidden="true"
                    />
                  )}
                  <div className="min-w-0 flex-1">
                    <p className="font-mono text-xs leading-5 wrap-anywhere">
                      {check.url}
                    </p>
                    <p className={check.problem ? undefined : "text-xs"}>
                      {t(
                        check.problem
                          ? `admin.authMethods.problems.${check.problem}`
                          : "admin.authMethods.works",
                      )}
                    </p>
                    {check.detail && (
                      <p className="text-muted-foreground mt-1 font-mono text-xs wrap-anywhere">
                        {check.detail}
                      </p>
                    )}
                  </div>
                </li>
              ))}
            </ul>
          )
        )}

        <DialogFooter>
          <Button
            type="button"
            variant="outline"
            loading={test.isFetching}
            onClick={() => void test.refetch()}
          >
            <IconRefresh aria-hidden="true" />
            {t("admin.authMethods.again")}
          </Button>
          <Button type="button" onClick={() => setOpen(false)}>
            {t("common.close")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
