import { expect, it } from "vitest";
import { enhanceDropletForm } from "../src/form.ts";

it("is safe to call on the server: each form of the ref returns a function", () => {
  expect(globalThis).not.toHaveProperty("document");
  expect(enhanceDropletForm()).toBeTypeOf("function");
  expect(enhanceDropletForm({ action: "add" })).toBeTypeOf("function");
  expect(
    enhanceDropletForm(() => {
      throw new Error("read before a submit");
    }),
  ).toBeTypeOf("function");
});
