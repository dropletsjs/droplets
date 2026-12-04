import { afterEach, describe, expect, it, vi } from "vitest";
import { logger } from "../../src/core/logger.ts";
import type { TransportedEntry } from "../../src/runtime/payload-wire.ts";
import { createPromiseWarning } from "../../src/vite/template-promises.ts";

afterEach(() => {
  vi.restoreAllMocks();
});

describe("createPromiseWarning", () => {
  it("warns once per Handlebars droplet whose data holds a promise", () => {
    const report = vi.spyOn(logger, "report").mockImplementation(() => {});
    const warn = createPromiseWarning();
    const withPromise: TransportedEntry[] = [[["comments"], "Promise"]];
    warn({ droplet: "news", renderer: "handlebars", tables: [[[["at"], "Date"]], undefined] });
    expect(report).not.toHaveBeenCalled();
    warn({ droplet: "news", renderer: "handlebars", tables: [undefined, [...withPromise]] });
    warn({ droplet: "news", renderer: "handlebars", tables: [[...withPromise]] });
    expect(report).toHaveBeenCalledOnce();
    expect(report.mock.calls[0]?.[0]).toMatchObject({ droplet: "news", message: { code: "handlebars-data-promise" } });
    warn({ droplet: "feed", renderer: "handlebars", tables: [[...withPromise]] });
    expect(report).toHaveBeenCalledTimes(2);
  });

  it("says nothing for a renderer whose components wait", () => {
    const report = vi.spyOn(logger, "report").mockImplementation(() => {});
    const warn = createPromiseWarning();
    for (const renderer of ["svelte", "react", undefined]) {
      warn({ droplet: "news", renderer, tables: [[[["comments"], "Promise"]]] });
    }
    expect(report).not.toHaveBeenCalled();
  });
});
