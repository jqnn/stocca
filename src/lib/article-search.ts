/** The words of a search. An article is a hit if it contains all of them. */
export function searchWords(search: string | null | undefined): string[] {
  return search?.split(/\s+/).filter(Boolean) ?? [];
}

/** The single devices of `Article.compatibleWith`. */
export function compatibleDevices(compatibleWith: string | null): string[] {
  return (compatibleWith ?? "")
    .split(/[\n,;]/)
    .map((device) => device.trim())
    .filter(Boolean);
}

/**
 * The device that explains why `search` found the article, e.g. a printer
 * for a toner. Null if the article shows every word of the search itself.
 */
export function matchedDevice(
  article: {
    name: string;
    code: string;
    manufacturer: string | null;
    manufacturerNumber: string | null;
    compatibleWith: string | null;
  },
  search: string,
): string | null {
  const shown = [
    article.name,
    article.code,
    article.manufacturer,
    article.manufacturerNumber,
  ]
    .join(" ")
    .toLowerCase();
  const unexplained = searchWords(search.toLowerCase()).filter(
    (word) => !shown.includes(word),
  );
  let best: string | null = null;
  let bestHits = 0;
  for (const device of compatibleDevices(article.compatibleWith)) {
    const name = device.toLowerCase();
    const hits = unexplained.filter((word) => name.includes(word)).length;
    if (hits > bestHits) {
      best = device;
      bestHits = hits;
    }
  }
  return best;
}
