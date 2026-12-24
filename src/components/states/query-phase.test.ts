import { describe, expect, it } from "vitest";
import { type QueryLike, queryPhase } from "~/components/states/query-phase";

const query = (part: Partial<QueryLike<number[]>>): QueryLike<number[]> => ({
  data: undefined,
  error: null,
  fetchStatus: "idle",
  refetch: () => undefined,
  ...part,
});
const isEmpty = (rows: number[]) => rows.length === 0;

describe("queryPhase", () => {
  it("never calls missing data an empty list", () => {
    expect(queryPhase(query({ fetchStatus: "fetching" }), isEmpty)).toBe(
      "loading",
    );
    expect(queryPhase(query({ error: new Error("x") }), isEmpty)).toBe("error");
    expect(queryPhase(query({ fetchStatus: "paused" }), isEmpty)).toBe(
      "offline",
    );
  });

  it("is empty only when the server said so", () => {
    expect(queryPhase(query({ data: [] }), isEmpty)).toBe("empty");
    expect(queryPhase(query({ data: [1] }), isEmpty)).toBe("loaded");
  });

  it("keeps data on screen when a refresh fails", () => {
    expect(
      queryPhase(query({ data: [1], error: new Error("x") }), isEmpty),
    ).toBe("loaded");
  });
});
