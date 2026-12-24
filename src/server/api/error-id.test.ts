import { TRPCError } from "@trpc/server";
import { expect, it } from "vitest";
import { serverErrorId } from "~/server/api/error-id";

it("gives one failure one ID, however often tRPC wraps it", () => {
  const cause = new Error("connection lost");
  const wrap = () => new TRPCError({ code: "INTERNAL_SERVER_ERROR", cause });
  const id = serverErrorId(wrap());
  expect(id).toMatch(/^[0-9A-F]{4}-[0-9A-F]{4}$/);
  expect(serverErrorId(wrap())).toBe(id);
  expect(
    serverErrorId(new TRPCError({ code: "INTERNAL_SERVER_ERROR" })),
  ).not.toBe(id);
});

it("has no ID for errors the client caused", () => {
  expect(serverErrorId(new TRPCError({ code: "FORBIDDEN" }))).toBeNull();
});
