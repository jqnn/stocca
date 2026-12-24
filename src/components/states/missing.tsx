import { useTranslations } from "next-intl";

/** Stands for a value nobody entered, so a cell never looks broken. */
export function Missing() {
  const t = useTranslations("common");
  return (
    <span className="text-muted-foreground" title={t("notSet")}>
      <span aria-hidden="true">–</span>
      <span className="sr-only">{t("notSet")}</span>
    </span>
  );
}
