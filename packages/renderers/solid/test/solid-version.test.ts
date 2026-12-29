import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { compilePluginFile, installedSolid } from "../src/solid-version.ts";
import { fakeProject } from "./fake-project.ts";

const INSTALL = "install solid-js@^2.0.0 and @solidjs/web@^2.0.0, and @solidjs/vite-plugin@^3.0.0 as a dev dependency";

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

  it("is 2 with @solidjs/web and @solidjs/vite-plugin: the 2.x runtime and that plugin", () => {
    for (const solid of ["2.0.0", "2.1.0-rc.1"]) {
      const root = fakeProject({ solid, hasPlugin: true });
      expect(installedSolid({ root })).toEqual({ version: solid, runtime: "solid-2" });
      expect(compilePluginFile({ root })).toBe(join(root, "node_modules/@solidjs/vite-plugin/index.mjs"));
    }
  });

  it("is a version without a runtime: an error, with or without a plugin", () => {
    for (const solid of ["0.26.5", "3.0.0", "10.0.0"]) {
      const root = fakeProject({ solid, hasPlugin: true });
      const error = thrownBy({ run: () => installedSolid({ root }) });
      expect(error.code).toBe("solid-version-unsupported");
      expect(error.message).toContain(`solid() found solid-js ${solid} in ${root}`);
      expect(error.message).toContain(INSTALL);
    }
  });

  it("is missing: an error that says what to install, for 2 and for 1.9", () => {
    const root = fakeProject({ hasPlugin: true });
    const error = thrownBy({ run: () => installedSolid({ root }) });
    expect(error.code).toBe("solid-not-installed");
    expect(error.message).toContain(`solid() found no solid-js installed in ${root}`);
    expect(error.message).toContain(INSTALL);
    expect(error.message).toContain("for Solid 1.9: solid-js@^1.9.0, and vite-plugin-solid@^2.11.0");
  });

  it("is 2 without @solidjs/web: an error that names it", () => {
    const root = fakeProject({ solid: "2.0.0", hasPlugin: true, hasWeb: false });
    const error = thrownBy({ run: () => installedSolid({ root }) });
    expect(error.code).toBe("solid-web-not-installed");
    expect(error.message).toContain(`solid() found solid-js 2.0.0 in ${root}, but not @solidjs/web`);
    expect(error.message).toContain("install @solidjs/web@^2.0.0");
  });

  it.each([
    ["1.9.4", "vite-plugin-solid", "^2.11.0"],
    ["2.0.0", "@solidjs/vite-plugin", "^3.0.0"],
  ])("is %s without its Vite plugin: an error that names %s", (solid, plugin, range) => {
    const root = fakeProject({ solid });
    const error = thrownBy({ run: () => compilePluginFile({ root }) });
    expect(error.code).toBe("solid-plugin-not-installed");
    expect(error.message).toContain(`solid() found solid-js ${solid} in ${root}, but not ${plugin}`);
    expect(error.message).toContain(`install ${plugin}@${range} as a dev dependency`);
  });
});
