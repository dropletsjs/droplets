import { describe, expect, it } from "vitest";
import {
  config,
  DEFAULTS,
  isValidElementName,
  normalizeDropletsFolder,
  portOf,
  resolveConfig,
  resolveDevConfig,
} from "../../src/core/config.ts";

describe("config()", () => {
  it("is an identity helper", () => {
    const value = { dropletsFolder: "src/droplets" };
    expect(config(value)).toBe(value);
  });
});

describe("isValidElementName", () => {
  it.each([
    ["djs-droplet", true],
    ["a-b.c_d", true],
    ["x-", true],
    ["nohyphen", false],
    ["Upper-case", false],
    ["9-start", false],
  ])("%s -> %s", (name, valid) => {
    expect(isValidElementName(name)).toBe(valid);
  });
});

describe("normalizeDropletsFolder", () => {
  it.each([
    ["src/droplets", "src/droplets"],
    ["./src/droplets", "src/droplets"],
    ["src/droplets/", "src/droplets"],
    ["./src/droplets/", "src/droplets"],
    ["src\\droplets", "src/droplets"],
    ["src//droplets", "src/droplets"],
    ["  src/droplets  ", "src/droplets"],
  ])("%s -> %s", (input, expected) => {
    expect(normalizeDropletsFolder({ folder: input })).toBe(expected);
  });

  it("falls back to the default for empty values", () => {
    expect(normalizeDropletsFolder({ folder: "" })).toBe(DEFAULTS.dropletsFolder);
    expect(normalizeDropletsFolder({ folder: "./" })).toBe(DEFAULTS.dropletsFolder);
  });

  it("refuses a folder above the project root, naming the option and the value", () => {
    expect(() => normalizeDropletsFolder({ folder: "../elsewhere", option: "dropletsFolder" })).toThrow(
      expect.objectContaining({
        code: "folder-outside-project",
        message: expect.stringContaining('what: dropletsFolder must be a folder inside the project, got "../elsewhere"'),
      }),
    );
    expect(() => resolveConfig({ dropletsFolder: "src/../../widgets" })).toThrow(/dropletsFolder must be a folder inside the project/);
    expect(() => resolveConfig({ apiFolder: "../api" })).toThrow('apiFolder must be a folder inside the project, got "../api"');
    expect(normalizeDropletsFolder({ folder: "src/x/../droplets" })).toBe("src/droplets");
  });
});

describe("resolveConfig", () => {
  it("applies defaults", () => {
    expect(resolveConfig({})).toEqual({
      dropletsFolder: "src/droplets",
      apiFolder: "src/api",
      health: "/health",
      importMap: { path: "/importmap", auto: true },
      warnImportMap: true,
      element: "djs-droplet",
      trustedOrigins: [],
      fragmentCacheControl: "private, no-store, no-transform",
      fragmentDataEncoding: "plain",
      publicCacheControl: "no-cache",
      csrf: { checkOrigin: true },
      limits: DEFAULTS.limits,
      render: { timeout: 5000, rerunLoad: false },
      errorFormat: "agent",
      server: { port: DEFAULTS.serverPort },
    });
    // `dev` apart, for the Vite plugin: a production server never resolves it.
    expect(resolveDevConfig({ user: {} })).toEqual({ server: { port: DEFAULTS.devPort }, strategy: "hmr", injectTool: false });
  });

  it("takes one location, an origin with an optional prefix, and refuses anything else", () => {
    expect(resolveConfig({}).location).toBeUndefined();
    expect(resolveConfig({ location: "https://shop.example/" }).location).toBe("https://shop.example");
    expect(resolveConfig({ location: "https://shop.example/mfe/" }).location).toBe("https://shop.example/mfe");
    expect(resolveConfig({ location: "http://localhost:3000" }).location).toBe("http://localhost:3000");
    for (const bad of [
      "*",
      "shop.example",
      "ftp://shop.example",
      "https://u:p@shop.example",
      "https://shop.example/a?x=1",
      "https://shop.example/#x",
      "https://shop.example//x",
      "https://shop.example/a\\b",
      `https://shop.example/${"a".repeat(300)}`,
      "https://*.example",
      "",
      42,
      ["https://shop.example"],
    ]) {
      expect(() => resolveConfig({ location: bad as string }), String(bad)).toThrow("location takes this server's public URL");
    }
  });

  it("takes one host, an origin without a path, and refuses anything else", () => {
    expect(resolveConfig({}).host).toBeUndefined();
    expect(resolveConfig({ host: "https://shop.example/" }).host).toBe("https://shop.example");
    expect(resolveConfig({ host: "http://localhost:3000" }).host).toBe("http://localhost:3000");
    for (const bad of ["*", "shop.example", "https://shop.example/cart", "https://shop.example/?x=1", "", 42, ["https://shop.example"]]) {
      expect(() => resolveConfig({ host: bad as string }), String(bad)).toThrow("host takes the origin of the page");
    }
  });

  it("normalizes trustedOrigins and refuses what is not an origin", () => {
    expect(resolveConfig({ trustedOrigins: ["https://shop.example/", "http://localhost:3000", "*"] }).trustedOrigins).toEqual([
      "https://shop.example",
      "http://localhost:3000",
      "*",
    ]);
    for (const bad of ["shop.example", "https://shop.example/cart", ""]) {
      expect(() => resolveConfig({ trustedOrigins: [bad] }), bad).toThrow("trustedOrigins takes origins");
    }
    expect(() => resolveConfig({ trustedOrigins: "https://a.example" as never })).toThrow("must be a list");
    expect(resolveConfig({ csrf: { checkOrigin: false } }).csrf).toEqual({ checkOrigin: false });
  });

  it("takes a Cache-Control for fragments, or false for none", () => {
    expect(resolveConfig({ fragmentCacheControl: " public, max-age=60 " }).fragmentCacheControl).toBe("public, max-age=60");
    expect(resolveConfig({ fragmentCacheControl: false }).fragmentCacheControl).toBe(false);
    for (const bad of ["", "a\r\nset-cookie: x=1", 60]) {
      expect(() => resolveConfig({ fragmentCacheControl: bad as never }), String(bad)).toThrow("fragmentCacheControl must be");
    }
  });

  it("takes a Cache-Control for public/, or false for none, checked as the fragments' one", () => {
    expect(resolveConfig({ publicCacheControl: " public, max-age=3600 " }).publicCacheControl).toBe("public, max-age=3600");
    expect(resolveConfig({ publicCacheControl: false }).publicCacheControl).toBe(false);
    for (const bad of ["", "a\r\nset-cookie: x=1", 60, true]) {
      expect(() => resolveConfig({ publicCacheControl: bad as never }), String(bad)).toThrow(
        /publicCacheControl must be a Cache-Control value such as "no-cache", or false/,
      );
    }
  });

  it("takes render.timeout from 0 to the longest timer, or Infinity; render: {} is the default", () => {
    for (const timeout of [0, 2147483647, Number.POSITIVE_INFINITY]) {
      expect(resolveConfig({ render: { timeout } }).render, String(timeout)).toEqual({ timeout, rerunLoad: false });
    }
    expect(resolveConfig({ render: {} }).render).toEqual({ timeout: 5000, rerunLoad: false });
  });

  it("takes render.rerunLoad as true or false, false by default, apart from timeout", () => {
    expect(resolveConfig({ render: { rerunLoad: true } }).render).toEqual({ timeout: 5000, rerunLoad: true });
    expect(resolveConfig({ render: { timeout: 0, rerunLoad: false } }).render).toEqual({ timeout: 0, rerunLoad: false });
  });

  it("refuses a render.rerunLoad that is not a boolean, with its own code", () => {
    const cases: Array<[unknown, string]> = [
      ["true", '"true"'],
      [1, "1"],
      [null, "null"],
    ];
    for (const [rerunLoad, shown] of cases) {
      expect(() => resolveConfig({ render: { rerunLoad: rerunLoad as never } }), shown).toThrow(
        expect.objectContaining({
          code: "render-rerun-load-not-boolean",
          message: expect.stringContaining(`  what: render.rerunLoad must be true or false, got ${shown}\n`),
        }),
      );
    }
  });

  it("refuses any other render or render.timeout, naming the range", () => {
    const range = "use 0 (wait for no promise) up to 2147483647 ms, or Infinity (wait forever)";
    expect(() => resolveConfig({ render: 5000 as never })).toThrow(
      expect.objectContaining({
        code: "render-not-object",
        message: expect.stringContaining("what: render must be an object such as { timeout: 10000 }, got 5000\n"),
      }),
    );
    const cases: Array<[unknown, string, string]> = [
      ["5s", "render-timeout-not-number", 'render.timeout must be a number of milliseconds, got "5s"'],
      [Number.NaN, "render-timeout-not-number", "render.timeout must be a number of milliseconds, got NaN"],
      [null, "render-timeout-not-number", "render.timeout must be a number of milliseconds, got null"],
      [true, "render-timeout-not-number", "render.timeout must be a number of milliseconds, got true"],
      [-5, "render-timeout-negative", "render.timeout cannot be negative, got -5"],
      [Number.NEGATIVE_INFINITY, "render-timeout-negative", "render.timeout cannot be negative, got -Infinity"],
      [2.5, "render-timeout-not-whole", "render.timeout must be a whole number of milliseconds, got 2.5"],
      [2147483648, "render-timeout-too-long", "render.timeout is longer than a timer can wait, got 2147483648"],
    ];
    for (const [timeout, code, what] of cases) {
      expect(() => resolveConfig({ render: { timeout: timeout as never } }), String(timeout)).toThrow(
        expect.objectContaining({ code, message: expect.stringContaining(`  what: ${what}\n  fix: ${range}\n`) }),
      );
    }
  });

  it('takes errorFormat "agent" or "human", "agent" by default, and refuses anything else with its own code', () => {
    expect(resolveConfig({}).errorFormat).toBe("agent");
    expect(resolveConfig({ errorFormat: "human" }).errorFormat).toBe("human");
    for (const value of ["Human", "json", 1, null]) {
      expect(() => resolveConfig({ errorFormat: value as never }), String(value)).toThrow(
        expect.objectContaining({
          code: "error-format-invalid",
          message: expect.stringContaining(`errorFormat is ${typeof value === "string" ? JSON.stringify(value) : String(value)}`),
        }),
      );
    }
  });

  it('takes fragmentDataEncoding "plain" or "base64", "plain" by default, and refuses anything else with its own code', () => {
    expect(resolveConfig({}).fragmentDataEncoding).toBe("plain");
    expect(resolveConfig({ fragmentDataEncoding: "base64" }).fragmentDataEncoding).toBe("base64");
    expect(resolveConfig({ fragmentDataEncoding: "plain" }).fragmentDataEncoding).toBe("plain");
    const cases: Array<[unknown, string]> = [
      ["json", '"json"'],
      ["Base64", '"Base64"'],
      [true, "true"],
      [null, "null"],
    ];
    for (const [value, shown] of cases) {
      expect(() => resolveConfig({ fragmentDataEncoding: value as never }), shown).toThrow(
        expect.objectContaining({
          code: "fragment-data-encoding-invalid",
          message: expect.stringContaining(`  what: fragmentDataEncoding is ${shown}\n  fix: write "plain"`),
        }),
      );
    }
  });

  it("merges limits with the defaults and refuses non-positive ones", () => {
    expect(resolveConfig({ limits: { multipart: 1 } }).limits).toEqual({ ...DEFAULTS.limits, multipart: 1 });
    expect(resolveConfig({ limits: { json: Infinity } }).limits.json).toBe(Infinity);
    expect(() => resolveConfig({ limits: { json: 0 } })).toThrow("limits.json must be a positive number of bytes");
  });

  it("takes a dev strategy and refuses an unknown one", () => {
    expect(resolveDevConfig({ user: { dev: { strategy: "reload" } } }).strategy).toBe("reload");
    expect(resolveDevConfig({ user: { dev: { strategy: "manual" } } }).strategy).toBe("manual");
    expect(() => resolveDevConfig({ user: { dev: { strategy: "hot" as never } } })).toThrow(
      expect.objectContaining({
        code: "dev-strategy-invalid",
        message: expect.stringContaining('  what: dev.strategy is "hot"\n  fix: use "hmr", "remount", "reload", "manual"\n'),
      }),
    );
  });

  it("accepts a custom element name and rejects invalid ones", () => {
    expect(resolveConfig({ element: "acme-widget" }).element).toBe("acme-widget");
    expect(resolveConfig({ element: "djs-svelte" }).element).toBe("djs-svelte");
    for (const bad of ["droplet", "Djs-Droplet", "1-x", "-x", "djs droplet", ""]) {
      expect(() => resolveConfig({ element: bad }), bad).toThrow(/not a valid custom element name/);
    }
  });

  it("lets PORT override server.port, never dev.server.port", () => {
    const user = { dev: { server: { port: 3000 } }, server: { port: 4000 } };
    expect(resolveConfig(user, { port: "9000" }).server.port).toBe(9000);
    expect(resolveDevConfig({ user }).server.port).toBe(3000);
  });

  it("takes PORT only as an integer from 0 to 65535, and ignores anything else", () => {
    const user = { dev: { server: { port: 3000 } }, server: { port: 4000 } };
    for (const bad of ["nope", "-1", "1.5", "70000", "65536", "8e2", "0x1f", " ", "8080abc"]) {
      expect(resolveConfig(user, { port: bad }).server.port, bad).toBe(4000);
      expect(portOf({ value: bad }), bad).toBeUndefined();
    }
    expect(resolveConfig(user, { port: "65535" }).server.port).toBe(65535);
    expect(resolveConfig(user, { port: " 8080 " }).server.port).toBe(8080);
    expect(portOf({ value: "0" })).toBe(0);
    // 0 is a port, but means "pick one": the config's own port stands.
    expect(resolveConfig(user, { port: "0" }).server.port).toBe(4000);
    expect(resolveConfig(user, { port: "" }).server.port).toBe(4000);
    expect(portOf({ value: undefined })).toBeUndefined();
  });

  it("maps cors: true to a wildcard origin and passes objects through", () => {
    expect(resolveConfig({ cors: true }).cors).toEqual({ origin: "*" });
    expect(resolveConfig({ cors: false }).cors).toBeUndefined();
    const options = { origin: ["http://a.test"], credentials: true };
    expect(resolveConfig({ cors: options }).cors).toBe(options);
  });

  it("serves the import map automatically at /importmap, or where it is told", () => {
    expect(resolveConfig({}).importMap).toEqual({ path: "/importmap", auto: true });
    expect(resolveConfig({ importMap: "/vendor" }).importMap).toEqual({ path: "/vendor", auto: false });
    expect(resolveConfig({ importMap: false }).importMap).toBe(false);
    expect(resolveConfig({ warnImportMap: false }).warnImportMap).toBe(false);
    expect(() => resolveConfig({ importMap: "/droplets/map" })).toThrow(/importMap must be a path/);
  });

  it("refuses an import map and a health check on the same path", () => {
    expect(() => resolveConfig({ health: "/importmap" })).toThrow(/answer the same path/);
    expect(() => resolveConfig({ health: "/map.js", importMap: "/map" })).toThrow(/answer the same path/);
    expect(resolveConfig({ health: "/importmap", importMap: false }).health).toBe("/importmap");
  });

  it("defaults the health check to /health, and allows moving or disabling it", () => {
    expect(resolveConfig({}).health).toBe("/health");
    expect(resolveConfig({ health: "/healthz" }).health).toBe("/healthz");
    expect(resolveConfig({ health: false }).health).toBe(false);
  });

  it("rejects health paths the framework owns", () => {
    for (const bad of [
      "/",
      "health",
      "/index.js",
      "/env.js",
      "/index.css",
      "/droplets",
      "/droplets/x",
      "/assets/h",
      "/api/health",
      "/h?x",
      "/a b",
    ]) {
      expect(() => resolveConfig({ health: bad }), bad).toThrow(/health must be a path/);
    }
    expect(resolveConfig({ health: "/apix" }).health).toBe("/apix");
  });

  it("normalises the API folder and keeps index as given", () => {
    expect(resolveConfig({}).apiFolder).toBe("src/api");
    expect(resolveConfig({ apiFolder: "./server/api/" }).apiFolder).toBe("server/api");
    expect(resolveConfig({}).index).toBeUndefined();
    expect(resolveConfig({ index: false }).index).toBe(false);
    expect(resolveConfig({ index: "./home.html" }).index).toBe("./home.html");
  });

  it("normalises the droplets folder", () => {
    expect(resolveConfig({ dropletsFolder: "./src/droplets/" }).dropletsFolder).toBe("src/droplets");
  });
});
