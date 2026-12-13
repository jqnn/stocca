import { getTranslations } from "next-intl/server";
import { cn } from "~/lib/utils";

const ITEMS = [
  { key: "one", stock: 24, min: 10 },
  { key: "two", stock: 3, min: 8 },
  { key: "three", stock: 12, min: 5 },
  { key: "four", stock: 0, min: 2 },
] as const;

/** Decorative sample stock list on the sign-in page. */
export async function LoginIllustration() {
  const t = await getTranslations("login.sample");

  return (
    <div
      aria-hidden="true"
      className="bg-background w-full max-w-sm rounded-xl border p-5 shadow-xl"
    >
      <div className="flex items-start justify-between gap-4">
        <div>
          <p className="font-display text-lg font-semibold">{t("title")}</p>
          <p className="text-muted-foreground text-sm">{t("subtitle")}</p>
        </div>
        <span className="bg-signal-soft text-signal-foreground inline-flex h-6 items-center gap-1.5 rounded-full px-2.5 text-xs font-medium">
          <span className="bg-signal size-1.5 rounded-full" />
          {t("status")}
        </span>
      </div>

      <ul className="mt-4 divide-y rounded-lg border">
        {ITEMS.map((item) => {
          const low = item.stock < item.min;
          return (
            <li key={item.key} className="flex items-center gap-3 px-3 py-2.5">
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm">
                  {t(`items.${item.key}`)}
                </span>
                <span className="text-muted-foreground block text-xs">
                  {t("minimum", { count: item.min })}
                </span>
              </span>
              <span
                className={cn(
                  "rounded-md px-2 py-0.5 text-sm font-semibold tabular-nums",
                  low
                    ? "bg-signal-soft text-signal-foreground"
                    : "bg-muted text-foreground",
                )}
              >
                {item.stock}
              </span>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
