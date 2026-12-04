import type { ChildProcess } from "node:child_process";
import { existsSync } from "node:fs";
import { readFile, rm } from "node:fs/promises";
import { request, type IncomingHttpHeaders } from "node:http";
import { createServer, type AddressInfo } from "node:net";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { createBuilder, type PluginOption } from "vite";
import type { ViteUserConfig } from "vitest/config";

export type UnrenderedInput = { html: string };

/**
 * A fragment with its render id taken out, so two renders of one request
 * compare equal: the id is in its `data-droplet-render` and in the promise
 * ids of its base64 data payload.
 */
export function unrendered({ html }: UnrenderedInput): string {
  const render = / data-droplet-render="([^"]+)"/.exec(html)?.[1];
  if (!render) return html;
  return html
    .replace(
      /(data-droplet-payload="(?:data|server)">)([^<]+)</g,
      (_all, open: string, body: string) => `${open}${Buffer.from(body, "base64").toString().replaceAll(render, "R")}<`,
    )
    .replaceAll(render, "R");
}

/** happy-dom, where a `<link rel="stylesheet">` the element appends must not throw. */
export const happyDom = {
  environment: "happy-dom",
  environmentOptions: { happyDOM: { settings: { handleDisabledFileLoadingAsSuccess: true } } },
} satisfies NonNullable<ViteUserConfig["test"]>;

/** A renderer's suite. The conformance kit mounts the built bundles in happy-dom. */
export const rendererTests: ViteUserConfig = {
  test: { include: ["test/**/*.test.ts"], ...happyDom, testTimeout: 60_000 },
};

/** An adapter's suite: it builds the fixture app in a `beforeAll` and serves it, so hooks get the tests' 60 s too. */
export const adapterTests: ViteUserConfig = {
  test: { include: ["test/**/*.test.ts"], environment: "node", testTimeout: 60_000, hookTimeout: 60_000 },
};

/** The framework's own fixture app (the fake renderer of `@dropletsjs/droplets/testing`, element `test-droplet`), which every adapter's tests build. */
export const FIXTURE_ROOT = fileURLToPath(new URL("../droplets/test/fixtures/app/", import.meta.url));

export type BuildFixtureAppInput = { outDir: string; plugins: PluginOption[] };

/** Builds the fixture app with `plugins` (an adapter's `droplets()`) into `outDir`, emptied first; `@dropletsjs/droplets` must be built. */
export async function buildFixtureApp({ outDir, plugins }: BuildFixtureAppInput): Promise<void> {
  if (!existsSync(resolve(FIXTURE_ROOT, "../../../dist/vite.js"))) {
    throw new Error("Build @dropletsjs/droplets first (pnpm build at the root).");
  }
  await rm(outDir, { recursive: true, force: true });
  const builder = await createBuilder({ root: FIXTURE_ROOT, configFile: false, logLevel: "silent", build: { outDir }, plugins });
  await builder.buildApp();
}

/** A port the OS has free now, on every interface and on each loopback address, for a server that must be told its port before it starts. */
export async function freePort(): Promise<number> {
  for (let attempt = 1; attempt <= 100; attempt++) {
    const port = await anyPort();
    // macOS hands a probe on every interface a port another process holds on
    // 127.0.0.1 or ::1 alone, and lets the server bind it too; a `localhost`
    // fetch then reaches that process, never the server.
    if (!(await isTaken({ port, host: "127.0.0.1" })) && !(await isTaken({ port, host: "::1" }))) return port;
  }
  throw new Error("no port free on every interface and loopback address after 100 tries");
}

function anyPort(): Promise<number> {
  return new Promise((done, fail) => {
    const probe = createServer();
    probe.once("error", fail);
    probe.listen(0, () => {
      const { port } = probe.address() as AddressInfo;
      probe.close(() => done(port));
    });
  });
}

type IsTakenInput = { port: number; host: string };

/** Whether another socket listens on `host:port`; a host the machine lacks (no IPv6) holds nothing. */
function isTaken({ port, host }: IsTakenInput): Promise<boolean> {
  return new Promise((done, fail) => {
    const probe = createServer();
    probe.once("error", (error: NodeJS.ErrnoException) => {
      if (error.code === "EADDRINUSE") done(true);
      else if (error.code === "EADDRNOTAVAIL" || error.code === "EAFNOSUPPORT") done(false);
      else fail(error);
    });
    probe.listen(port, host, () => probe.close(() => done(false)));
  });
}

export type OnFreePortInput<T> = {
  /** Starts the server on `port`, or throws why it could not (a child's exit with its output, Vite's own error). */
  start: (port: number) => Promise<T>;
};

/**
 * `start` on a port from `freePort()`, and again on a new one when that
 * port turns out taken: the probe frees it before the server binds it, and
 * another process may take it in between.
 */
export async function onFreePort<T>({ start }: OnFreePortInput<T>): Promise<T> {
  for (let attempt = 1; ; attempt++) {
    try {
      return await start(await freePort());
    } catch (error) {
      if (attempt === 5 || !isPortTaken(error)) throw error;
    }
  }
}

/** Node's, Vite's, Bun's, Deno's and workerd's words for a port someone else holds. */
function isPortTaken(error: unknown): boolean {
  const text = error instanceof Error ? `${(error as NodeJS.ErrnoException).code ?? ""} ${error.message}` : String(error);
  return /EADDRINUSE|AddrInUse|already in use|is port \d+ in use/i.test(text);
}

export type ListensOnInput = { output: string; port: number };

/**
 * Whether a server's own output names `port` (Vite's `Local:` line, Bun's
 * `Started server:`, `deno serve`'s `Listening on`): its word that it holds
 * the port, where any process on the port could answer a fetch.
 */
export function listensOn({ output, port }: ListensOnInput): boolean {
  // Without the colours a CI may force on.
  return new RegExp(`:${port}(?![0-9])`).test(output.replace(/\u001b\[[0-9;]*m/g, ""));
}

export type FromBuildInput = { outDir: string };

/**
 * An `isOurs` for a built server, which says nothing when it starts: the
 * answer names the build in `outDir` (`client/droplets.json`'s `__hash`), as
 * every fragment does in `x-droplets-build`.
 */
export async function fromBuild({ outDir }: FromBuildInput): Promise<(response: Response) => boolean> {
  const { __hash: hash } = JSON.parse(await readFile(resolve(outDir, "client/droplets.json"), "utf8")) as { __hash: string };
  return (response) => response.headers.get("x-droplets-build") === hash;
}

export type WaitForServerInput = {
  url: string;
  child: ChildProcess;
  name: string;
  /** The child's output so far, for the error when it exits. */
  output?: () => string;
  /** Whether the answer is the child's own (`listensOn` its output, `fromBuild`), not another server's on the port. */
  isOurs?: (response: Response) => boolean;
};

/** Polls `url` every 100 ms, up to ten seconds, until it answers ok and `isOurs`; fails as soon as `child` (the `name` server) exits, with its `output`. */
export async function waitForServer({ url, child, name, isOurs, output }: WaitForServerInput): Promise<void> {
  for (let i = 0; i < 100; i++) {
    if (child.exitCode !== null) throw new Error(`${name} exited with ${child.exitCode}${output ? `:\n${output()}` : ""}`);
    try {
      const response = await fetch(url);
      if (response.ok && (isOurs?.(response) ?? true)) return;
    } catch {
      // Not listening yet: try again.
    }
    await new Promise((wake) => setTimeout(wake, 100));
  }
  throw new Error(`${url} never answered`);
}

export type StopServerInput = { child: ChildProcess | undefined; timeout?: number };

/** Sends `child` SIGTERM and resolves once it has exited, sending SIGKILL after `timeout` ms (default 5 s); a child that never started or already exited resolves at once. */
export async function stopServer({ child, timeout = 5_000 }: StopServerInput): Promise<void> {
  if (!child || child.exitCode !== null || child.signalCode !== null) return;
  const exited = new Promise<void>((done) => child.once("exit", () => done()));
  child.kill();
  const timer = setTimeout(() => child.kill("SIGKILL"), timeout);
  await exited;
  clearTimeout(timer);
}

export type RawGetInput = { url: string; headers?: Record<string, string> };

export type RawAnswer = { status: number; headers: IncomingHttpHeaders; body: Buffer };

/** A GET over `node:http`, its body as the server sent it: `fetch` would decode a `Content-Encoding`. */
export function rawGet({ url, headers = {} }: RawGetInput): Promise<RawAnswer> {
  return new Promise((done, fail) => {
    request(url, { headers }, (res) => {
      const chunks: Buffer[] = [];
      res.on("data", (chunk: Buffer) => chunks.push(chunk));
      res.on("end", () => done({ status: res.statusCode ?? 0, headers: res.headers, body: Buffer.concat(chunks) }));
      res.on("error", fail);
    })
      .on("error", fail)
      .end();
  });
}

/**
 * A script for `bun -e` or `deno eval` that prints, as JSON, whether the
 * brand of `render.timeout`'s abort reason survives `AbortSignal.any` and
 * both copies `withSignal` makes, and whether the copy's body and the
 * original's both stay readable.
 */
export function renderTimeoutProbe(): string {
  const module = fileURLToPath(new URL("../droplets/src/runtime/render-timeout.ts", import.meta.url));
  return `const { createDeadline, isRenderTimeout, withSignal } = await import(${JSON.stringify(module)});
const deadline = createDeadline({ timeout: 50 });
const signal = AbortSignal.any([new AbortController().signal, deadline.signal]);
const original = new Request("http://drops.test/", { method: "POST", body: '{"a":1}' });
const moved = withSignal({ request: original, signal });
const used = new Request("http://drops.test/", { method: "POST", body: "a=1" });
await used.text();
const bodyless = withSignal({ request: used, signal });
const body = await moved.text();
const originalBody = await original.text();
await new Promise((resolve) => signal.addEventListener("abort", resolve));
console.log(JSON.stringify({ any: isRenderTimeout(signal.reason), moved: isRenderTimeout(moved.signal.reason), bodyless: isRenderTimeout(bodyless.signal.reason), name: signal.reason.name, body, originalBody, hasBody: bodyless.body !== null }));
`;
}
