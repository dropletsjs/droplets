/** What Solid's production server build says of an error the component took itself. */
import { afterEach, expect, it, vi } from "vitest";
import { render } from "../../src/solid-2/server.ts";
import { Guarded } from "./components.tsx";

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

it("keeps the message of a contained error on the server: the HTML and the records say the same generic one", async () => {
  vi.stubEnv("DEV", false);
  const logged = vi.spyOn(console, "error").mockImplementation(() => {});
  const failure = new Error("password is hunter2");
  const data = { name: "ana", compute: () => Promise.reject(failure) };
  const context = { droplet: "hello", kind: "droplet", renderId: "r1", actionUrl: () => "" } as const;
  const output = await render({ default: Guarded }, { data } as never, context);

  expect(JSON.stringify(output)).not.toContain("hunter2");
  const { html, records } = output as { html: string; records: unknown[][] };
  expect(html).toContain('data-testid="caught">Internal Server Error</p>');
  const errors = records.filter(([, kind]) => kind === "error" || kind === "rejected");
  expect(errors.length).toBeGreaterThan(0);
  expect(new Set(errors.map(([, , message]) => message))).toEqual(new Set(["Internal Server Error"]));
  expect(logged).toHaveBeenCalledExactlyOnceWith(expect.stringContaining("solid-error-contained"), failure);
});
