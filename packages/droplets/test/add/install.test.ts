import { mkdtempSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { missingPackages } from "../../src/add/add.ts";
import { frameworkNamed, SOLID_1 } from "../../src/add/catalog.ts";
import { coreVersion, detectPackageManager, forProject, installCommand, isInstalled } from "../../src/add/install.ts";

describe("the package manager", () => {
  it("is the one running djs, else the nearest lockfile's, else npm", () => {
    const top = mkdtempSync(join(tmpdir(), "djs-pm-"));
    const project = join(top, "apps", "web");
    mkdirSync(project, { recursive: true });
    expect(detectPackageManager({ root: project, agent: "bun/1.4.4 npm/? node/v24.0.0 darwin arm64" })).toBe("bun");
    expect(detectPackageManager({ root: project, agent: "" })).toBe("npm");
    writeFileSync(join(top, "pnpm-lock.yaml"), "");
    expect(detectPackageManager({ root: project, agent: "" })).toBe("pnpm");
    writeFileSync(join(project, "deno.lock"), "{}");
    expect(detectPackageManager({ root: project, agent: "" })).toBe("deno");
  });

  it("adds dependencies and dev dependencies in each one's words", () => {
    expect(installCommand({ pm: "npm", specs: ["react@^19.0.0"], isDev: true })).toEqual(["npm", "install", "--save-dev", "react@^19.0.0"]);
    expect(installCommand({ pm: "pnpm", specs: ["vue@^3.5.0"], isDev: false })).toEqual(["pnpm", "add", "vue@^3.5.0"]);
    expect(installCommand({ pm: "yarn", specs: ["a"], isDev: true })).toEqual(["yarn", "add", "--dev", "a"]);
    expect(installCommand({ pm: "bun", specs: ["a"], isDev: true })).toEqual(["bun", "add", "--dev", "a"]);
    expect(installCommand({ pm: "deno", specs: ["hono@^4.13.0", "@types/react"], isDev: true })).toEqual([
      "deno",
      "add",
      "--dev",
      "npm:hono@^4.13.0",
      "npm:@types/react",
    ]);
  });

  it("finds packages in node_modules up the tree", () => {
    const top = mkdtempSync(join(tmpdir(), "djs-installed-"));
    mkdirSync(join(top, "node_modules", "@scope", "pkg"), { recursive: true });
    writeFileSync(join(top, "node_modules", "@scope", "pkg", "package.json"), "{}");
    mkdirSync(join(top, "app"));
    expect(isInstalled({ root: join(top, "app"), name: "@scope/pkg" })).toBe(true);
    expect(isInstalled({ root: join(top, "app"), name: "missing" })).toBe(false);
  });

  it("pins the renderer to the version of the core the project has installed", () => {
    const top = mkdtempSync(join(tmpdir(), "djs-core-"));
    const core = join(top, "node_modules", "@dropletsjs", "droplets");
    mkdirSync(core, { recursive: true });
    writeFileSync(join(core, "package.json"), JSON.stringify({ name: "@dropletsjs/droplets", version: "1.2.3" }));
    mkdirSync(join(top, "app"));
    expect(coreVersion({ root: join(top, "app") })).toBe("1.2.3");

    const react = frameworkNamed({ name: "react" }) ?? expect.unreachable("react");
    expect(missingPackages({ root: join(top, "app"), framework: react })).toEqual({
      dependencies: ["react@^19.0.0", "react-dom@^19.0.0"],
      devDependencies: ["@dropletsjs/renderer-react@1.2.3", "@types/react@^19.0.0", "@types/react-dom@^19.0.0"],
    });
    const vue = frameworkNamed({ name: "vue" }) ?? expect.unreachable("vue");
    expect(
      installCommand({ pm: "npm", specs: missingPackages({ root: join(top, "app"), framework: vue }).devDependencies, isDev: true }),
    ).toEqual(["npm", "install", "--save-dev", "@dropletsjs/renderer-vue@1.2.3"]);
  });

  it("falls back to the version of the core running djs", () => {
    const own = JSON.parse(readFileSync(new URL("../../package.json", import.meta.url), "utf8")) as { version: string };
    const lone = mkdtempSync(join(tmpdir(), "djs-lone-"));
    expect(coreVersion({ root: lone })).toBe(own.version);
    expect(
      missingPackages({ root: lone, framework: frameworkNamed({ name: "svelte" }) ?? expect.unreachable("svelte") }).devDependencies,
    ).toEqual([`@dropletsjs/renderer-svelte@${own.version}`]);
  });

  it("keeps the Solid a project has, and never installs a part of the other major", () => {
    const solid = frameworkNamed({ name: "solid" }) ?? expect.unreachable("solid");
    const missingIn = (solidVersion?: string) => {
      const root = mkdtempSync(join(tmpdir(), "djs-solid-"));
      if (solidVersion) {
        mkdirSync(join(root, "node_modules", "solid-js"), { recursive: true });
        writeFileSync(join(root, "node_modules", "solid-js", "package.json"), JSON.stringify({ version: solidVersion }));
      }
      const framework = forProject({ root, framework: solid });
      return { framework, missing: missingPackages({ root, framework, version: "1.2.3" }) };
    };
    expect(missingIn("1.9.18")).toEqual({
      framework: SOLID_1,
      missing: { dependencies: [], devDependencies: ["@dropletsjs/renderer-solid@1.2.3", "vite-plugin-solid@^2.11.0"] },
    });
    expect(missingIn("2.0.6")).toEqual({
      framework: solid,
      missing: {
        dependencies: ["@solidjs/web@^2.0.0"],
        devDependencies: ["@dropletsjs/renderer-solid@1.2.3", "@solidjs/vite-plugin@^3.0.0"],
      },
    });
    expect(missingIn()).toEqual({
      framework: solid,
      missing: {
        dependencies: ["solid-js@^2.0.0", "@solidjs/web@^2.0.0"],
        devDependencies: ["@dropletsjs/renderer-solid@1.2.3", "@solidjs/vite-plugin@^3.0.0"],
      },
    });
  });
});
