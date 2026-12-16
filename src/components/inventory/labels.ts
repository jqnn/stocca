"use client";

import type { LabelFormat } from "~/lib/validators";

/** URL of the label PDF of the given articles and kits. */
export function labelUrl(
  ids: number[],
  format: LabelFormat,
  start = 1,
  kitIds: number[] = [],
) {
  const params = new URLSearchParams({ format, start: String(start) });
  if (ids.length > 0) params.set("ids", ids.join(","));
  if (kitIds.length > 0) params.set("kits", kitIds.join(","));
  return `/api/labels?${params.toString()}`;
}
