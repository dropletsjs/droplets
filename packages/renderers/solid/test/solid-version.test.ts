import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { compilePluginFile, installedSolid } from "../src/solid-version.ts";
import { fakeProject } from "./fake-project.ts";

type ThrownByInput = { run: () => unknown };

function thrownBy({ run }: ThrownByInput): Error & { code?: string } {
  try {
    run();
  } catch (error) {
    return error as Error;
  }
  return expect.unreachable("nothing was thrown");
}

describe("the Solid a project has installed", () => {
  it("is 1.9 with vite-plugin-solid: the 1.x runtime and the project's own plugin, as an ES module", () => {
    const root = fakeProject({ solid: "1.9.4", hasPlugin: true });
    expect(installedSolid({ root })).toEqual({ version: "1.9.4", runtime: "solid-1" });
    expect(compilePluginFile({ root })).toBe(join(root, "node_modules/vite-plugin-solid/index.mjs"));
  });

  it("is found from a folder below the one that has it", () => {
    const root = join(fakeProject({ solid: "1.9.4", hasPlugin: true }), "apps/web");
    mkdirSync(root, { recursive: true });
    expect(installedSolid({ root }).version).toBe("1.9.4");
    expect(compilePluginFile({ root })).toMatch(/vite-plugin-solid[\\/]index\.mjs$/);
  });

  it("is 2, which has no runtime yet: an error, with or without a plugin", () => {
    for (const solid of ["2.0.0", "2.1.0-rc.1"]) {
      const root = fakeProject({ solid, hasPlugin: true });
      const error = thrownBy({ run: () => installedSolid({ root }) });
      expect(error.code).toBe("solid-version-unsupported");
      expect(error.message).toContain(`solid() found solid-js ${solid} in ${root}`);
      expect(error.message).toContain("install solid-js@^1.9.0, and vite-plugin-solid@^2.11.0 as a dev dependency");
    }
  });

  it("is missing: an error that names both packages", () => {
    const root = fakeProject({ hasPlugin: true });
    const error = thrownBy({ run: () => installedSolid({ root }) });
    expect(error.code).toBe("solid-not-installed");
    expect(error.message).toContain(`solid() found no solid-js installed in ${root}`);
    expect(error.message).toContain("install solid-js@^1.9.0, and vite-plugin-solid@^2.11.0 as a dev dependency");
  });

  it("is 1.9 without vite-plugin-solid: an error that names the plugin", () => {
    const root = fakeProject({ solid: "1.9.4" });
    const error = thrownBy({ run: () => compilePluginFile({ root }) });
    expect(error.code).toBe("solid-plugin-not-installed");
    expect(error.message).toContain(`solid() found solid-js 1.9.4 in ${root}, but not vite-plugin-solid`);
    expect(error.message).toContain("install vite-plugin-solid@^2.11.0 as a dev dependency");
  });
});
