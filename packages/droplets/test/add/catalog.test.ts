import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { FRAMEWORKS, frameworkNamed, packageName, SOLID_1 } from "../../src/add/catalog.ts";

const renderers = fileURLToPath(new URL("../../../renderers/", import.meta.url));

describe("the framework catalog", () => {
  it.each([...FRAMEWORKS.map((f) => [f.name, f] as const), ["solid 1.9", SOLID_1] as const])(
    "%s installs what its renderer's peers ask for",
    (_, framework) => {
      const folder = framework.package.replace("@dropletsjs/renderer-", "");
      const pkg = JSON.parse(readFileSync(`${renderers}${folder}/package.json`, "utf8")) as {
        name: string;
        peerDependencies: Record<string, string>;
        peerDependenciesMeta?: Record<string, { optional?: boolean }>;
      };
      const isOptional = (name: string) => pkg.peerDependenciesMeta?.[name]?.optional === true;
      expect(pkg.name).toBe(framework.package);
      // One range of each peer: Solid's covers two major versions.
      const peers = Object.entries(pkg.peerDependencies)
        .filter(([name]) => name !== "vite" && name !== "@dropletsjs/droplets")
        .map(([name, range]) => ({ name, specs: range.split(" || ").map((one) => `${name}@${one}`), isOptional: isOptional(name) }));
      const installed = [...framework.dependencies, ...framework.devDependencies];
      for (const peer of peers) {
        const specs = installed.filter((spec) => packageName({ spec }) === peer.name);
        expect(specs, peer.name).toHaveLength(peer.isOptional ? specs.length : 1);
        expect(peer.specs, peer.name).toEqual(expect.arrayContaining(specs));
      }
      // An optional peer is a tool the renderer looks for, such as Solid's Vite plugin: the set for the version installed.
      const optional = peers.filter((peer) => peer.isOptional).map((peer) => peer.name);
      if (optional.length > 0) expect(optional.some((name) => installed.some((spec) => packageName({ spec }) === name))).toBe(true);
    },
  );

  it("finds a framework by renderer name, and Hono JSX as hono too", () => {
    expect(frameworkNamed({ name: "react" })?.factory).toBe("react");
    expect(frameworkNamed({ name: "hono" })?.name).toBe("hono-jsx");
    expect(frameworkNamed({ name: "angular" })).toBeUndefined();
  });

  it("reads the package name out of a spec", () => {
    expect(packageName({ spec: "react@^19.0.0" })).toBe("react");
    expect(packageName({ spec: "@types/react@^19.0.0" })).toBe("@types/react");
    expect(packageName({ spec: "@dropletsjs/renderer-vue" })).toBe("@dropletsjs/renderer-vue");
  });
});
