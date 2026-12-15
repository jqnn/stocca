import { describe, expect, it } from "vitest";
import type { DatabaseInspection } from "~/server/database/migrations";
import { setupStepOf } from "./setup";

const at = new Date("2026-12-01T10:00:00Z");

const managed = (
  states: ("applied" | "pending" | "failed")[],
): DatabaseInspection => ({
  state: "managed",
  migrations: states.map((state, index) => ({
    name: `m${index}`,
    state,
    appliedAt: state === "applied" ? at : null,
  })),
});

describe("setupStepOf", () => {
  it("reports database problems", () => {
    expect(
      setupStepOf({ state: "unreachable", code: "P1001" }, 0, false),
    ).toEqual({ step: "unreachable", code: "P1001" });
    expect(setupStepOf({ state: "foreign" }, 0, false)).toEqual({
      step: "foreign",
    });
  });

  it("reports a missing schema", () => {
    expect(setupStepOf({ state: "empty" }, 0, false)).toEqual({
      step: "database",
      failed: [],
    });
  });

  it("asks for the administrator once the schema is current", () => {
    expect(setupStepOf(managed(["applied", "applied"]), 0, false)).toEqual({
      step: "admin",
    });
    expect(setupStepOf(managed(["applied", "pending"]), 0, false)).toEqual({
      step: "database",
      failed: [],
    });
    expect(setupStepOf(managed(["applied", "failed"]), 0, false)).toEqual({
      step: "database",
      failed: ["m1"],
    });
  });

  it("loads the demo data instead on demo instances", () => {
    expect(setupStepOf(managed(["applied"]), 0, true)).toEqual({
      step: "demo",
    });
  });

  it("is closed as soon as any user exists, even with pending migrations", () => {
    expect(setupStepOf(managed(["applied", "pending"]), 1, false)).toEqual({
      step: "done",
    });
    expect(setupStepOf(managed(["applied", "failed"]), 3, true)).toEqual({
      step: "done",
    });
  });
});
