"use client";

import type { LabelFormat } from "~/lib/validators";

/** URL of the label PDF of the given articles. */
export function labelUrl(ids: number[], format: LabelFormat, start = 1) {
  const params = new URLSearchParams({
    ids: ids.join(","),
    format,
    start: String(start),
  });
  return `/api/labels?${params.toString()}`;
}
