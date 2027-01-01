import droplets, { api, hooks, importMapModule, publicEnvNames, tokenNonce, transport } from "virtual:droplets";
import { errorFormat } from "virtual:droplets-config";
import { dropletsError, formatMessage, formatterOf, setErrorFormatter } from "../errors/format.ts";
import {
  ACTIONS_NOT_OBJECT,
  DROPLET_LOAD_FAILED,
  DROPLET_RENDER_FAILED,
  ENTRIES_NOT_ARRAY,
  ENTRY_FILE_DUPLICATE,
  ENTRY_FILE_INVALID,
  ENTRY_HOST_INVALID,
  ENTRY_PROPS_NOT_OBJECT,
  ENTRY_SHAPE_INVALID,
  ERROR_PAGE_MISSING,
  HANDLE_ERROR_THREW,
  RENDERER_MISSING,
  RENDERER_OUTPUT_INVALID,
  TRANSFORM_RESULT_NOT_STRING,
  TRANSPORT_IGNORED,
} from "../errors/runtime.ts";
import { readRuntimeEnv } from "./env-store.ts";
import { logger } from "../core/logger.ts";
import type { ComponentKind, ComponentModule, HydrateMode, RendererServerModule, RenderProps, ServerRenderOutput } from "../renderer.ts";
import type { DropletMeta, DropletPayload, RenderResult } from "./app.ts";
import {
  checkLoadResult,
  createStamp,
  DropletRenderError,
  type PromiseStamp,
  runHandleError,
  settle,
  toWireError,
  UnhandledDropletError,
} from "./load.ts";
import { ACTION_NAME, actionUrlFor } from "./form.ts";
import { parseHost } from "./host.ts";
import { PropsError, prerenderKey, propsKey, validateProps } from "./props.ts";
import { type EncodePayloadInput, encodePayload as encodeWithBuiltins } from "./payload-encode.server.ts";
import { type Encoded, recordKey } from "./payload-wire.ts";
import { createRenderId } from "./render-id.ts";
import { isRenderTimeout, whenTimedOut } from "./render-timeout.ts";
import { requestInfo, withRequestInfo } from "./request-store.ts";
import { matchRoute, type ApiMatch, type ApiRoute } from "./routes.ts";
import { readTransport } from "./transport.ts";
import { isKebabName } from "./web-url.ts";
import {
  HttpError,
  isHostUrlPropsErrorInPrerender,
  isHttpError,
  isRedirect,
  type DropletLoadEvent,
  type Handle,
  type HandleServerError,
  type ImportMapHandler,
  type Action,
  type LoadEvent,
  type TransformEvent,
  type TransformInput,
} from "./server.ts";

// The SSR bundle is a realm of its own (a module runner under `vite dev`, its own file on Node).
setErrorFormatter(formatterOf({ format: errorFormat }));

type ServerLoad = (event: LoadEvent) => unknown;

/** What `+droplet.server.ts` may export. */
type ServerModule = {
  load?: ServerLoad;
  handleError?: unknown;
  entries?: () => unknown;
  transform?: TransformInput;
  actions?: unknown;
};
type ClientLoad = (event: DropletLoadEvent) => unknown;

/** What `+droplet.ts` may export: `load`, `handleError` and the `props` schema. */
type UniversalModule = { load?: ClientLoad; handleError?: unknown; props?: unknown };

type DropletRegistryEntry = {
  /** The component's file name, `+droplet.<ext>`, for the log; a script droplet has none here. */
  file?: string;
  /** The component module, as its renderer's Vite plugin compiled it: imported at start in a build, on demand under `vite dev`. */
  component?: () => Promise<ComponentModule>;
  /** The server side of the renderer that handles `component`. */
  renderer?: RendererServerModule;
  ssr?: boolean;
  hydrate?: HydrateMode;
  prerender?: boolean;
  load?: () => Promise<UniversalModule>;
  /** `+droplet.ts` or `+droplet.js`, for the log; set with `load`. */
  loadFile?: string;
  serverLoad?: () => Promise<ServerModule>;
  /** The error page module, in the droplet's framework; it follows the droplet's flags. */
  error?: () => Promise<ComponentModule>;
};

const authored = readTransport(transport);
if (import.meta.env.DEV) {
  for (const { name, reason } of authored.ignored) logger.report({ message: TRANSPORT_IGNORED, params: { name, reason } });
}
const transports = authored.entries.map(({ name, encode }) => ({ name, encode }));

/** The payload encoder with the transports of `src/hooks.ts`, tried before the built-ins. */
function encodePayload(input: EncodePayloadInput): Encoded {
  return encodeWithBuiltins({ ...input, transports });
}

/** By droplet id: a name from a URL only ever finds a droplet (`__proto__` finds nothing). */
const registry = new Map(Object.entries(droplets as Record<string, DropletRegistryEntry>));
const apiRoutes = api as ApiRoute[];

type FindEntryInput = { name: string };

function findEntry({ name }: FindEntryInput): DropletRegistryEntry | null {
  return registry.get(name) ?? null;
}

type RenderWithInput = {
  renderer: RendererServerModule | undefined;
  module: ComponentModule;
  props: RenderProps;
  droplet: string;
  kind: ComponentKind;
  /** The droplet's own props, for its `actionUrl()`; `props` is what the component renders with. */
  dropletProps: Record<string, unknown>;
  renderId?: string | undefined;
};

type RenderedComponent = { html: string; head: string | undefined; records: unknown; renderId: string };

/**
 * Renders a component through its renderer. The `children` value the
 * component receives outputs the `[data-droplet-children]` marker, where the
 * element puts the host's children in the browser; the renderer builds it.
 */
async function renderWith({
  renderer,
  module,
  props,
  droplet,
  kind,
  dropletProps,
  renderId = createRenderId(),
}: RenderWithInput): Promise<RenderedComponent> {
  if (!renderer || typeof renderer.render !== "function") {
    throw dropletsError({ message: RENDERER_MISSING, params: { kind }, droplet });
  }
  // The request's public location, never an untrusted header's; a token at build.
  const info = requestInfo();
  const actionUrl = actionUrlFor(info?.origin ?? "", droplet, dropletProps, info?.page);
  const context = { droplet, kind, renderId, actionUrl };
  // For `actionUrl()` of `$droplets/form`, anywhere the render calls it.
  const output: ServerRenderOutput = info
    ? await withRequestInfo({ ...info, render: { droplet, props: dropletProps } }, () => renderer.render(module, props, context))
    : await renderer.render(module, props, context);
  if (typeof output === "string") return { html: output, head: undefined, records: undefined, renderId };
  if (typeof output?.html !== "string") {
    throw dropletsError({ message: RENDERER_OUTPUT_INVALID, droplet });
  }
  return { html: output.html, head: output.head, records: output.records, renderId };
}

type RecordsWireInput = { entry: DropletRegistryEntry; records: unknown; droplet: string };

/** The renderer's hydration records in their wire form, for a droplet that hydrates. */
function recordsWireOf({ entry, records, droplet }: RecordsWireInput): { recordsWire?: Encoded } {
  if (records === undefined || entry.hydrate === false) return {};
  return { recordsWire: encodePayload({ value: records, what: "hydration records", droplet }) };
}

type IsAnswerInput = { error: unknown; event: LoadEvent };

/**
 * `error()` and `redirect()` are answers, not failures: they skip
 * `handleError`. So does a read of `host` the build cannot serve: it stops
 * the build instead of becoming the error page. So does whatever a load
 * throws once `render.timeout` passed: the app has answered 504 already.
 */
function isAnswer({ error, event }: IsAnswerInput): boolean {
  return isHttpError(error) || isRedirect(error) || isHostUrlPropsErrorInPrerender(error) || isRenderTimeout(event.request.signal.reason);
}

/** Whether a droplet exists, and how it wants to be rendered. */
export function getDropletMeta(name: string): DropletMeta {
  const entry = findEntry({ name });
  if (!entry?.component) {
    if (import.meta.env.DEV) logger.debug("unknown droplet", { droplet: name, known: [...registry.keys()] });
    return { exists: false, ssr: true };
  }
  return {
    exists: true,
    ssr: entry.ssr ?? true,
    hydrate: entry.hydrate ?? true,
    ...(entry.prerender ? { prerender: true } : {}),
  };
}

/**
 * Runs the `props` schema from `+droplet.ts` over the caller's props. Props
 * that do not match answer 400, before any load runs.
 */
export async function validateDropletProps(name: string, props: Record<string, unknown>): Promise<Record<string, unknown>> {
  const mod = await findEntry({ name })?.load?.();
  try {
    return await validateProps(name, mod?.props, props);
  } catch (error) {
    if (error instanceof PropsError) throw new HttpError(400, error.message);
    throw error;
  }
}

/** One render to make at build, as `entries` asked for it. */
export type BuildEntry = { props: Record<string, unknown>; host?: string; file?: string };

const ENTRY_KEYS = new Set(["props", "host", "file"]);

/**
 * The renders to make at build: `entries` from `+droplet.server.ts`, or
 * `[{}]`. Each is an event, `{ props?, host?, file? }`; `host` comes back as
 * an absolute URL string, `file` as a lowercase kebab-case name no other
 * entry of the droplet has.
 */
export async function getEntries(name: string): Promise<BuildEntry[]> {
  const mod = await findEntry({ name })?.serverLoad?.();
  if (typeof mod?.entries !== "function") return [{ props: {} }];
  const entries: unknown = await mod.entries();
  if (!Array.isArray(entries)) {
    throw dropletsError({ message: ENTRIES_NOT_ARRAY, droplet: name, file: "+droplet.server.ts" });
  }
  const files = new Set<string>();
  return entries.map((entry: unknown): BuildEntry => {
    const shape =
      typeof entry === "object" && entry !== null && !Array.isArray(entry)
        ? Object.keys(entry).filter((key) => !ENTRY_KEYS.has(key))
        : null;
    if (!shape || shape.length > 0) {
      throw dropletsError({ message: ENTRY_SHAPE_INVALID, params: { entry: String(JSON.stringify(entry)) }, droplet: name });
    }
    const { props, host, file } = entry as { props?: unknown; host?: unknown; file?: unknown };
    if (props !== undefined && (typeof props !== "object" || props === null || Array.isArray(props))) {
      throw dropletsError({ message: ENTRY_PROPS_NOT_OBJECT, params: { props: String(JSON.stringify(props)) }, droplet: name });
    }
    let url: URL | null = null;
    if (host !== undefined) {
      url = parseHost({ value: host });
      if (!url) throw dropletsError({ message: ENTRY_HOST_INVALID, params: { host: String(host) }, droplet: name });
    }
    if (file !== undefined) {
      if (typeof file !== "string" || !isKebabName({ name: file })) {
        throw dropletsError({ message: ENTRY_FILE_INVALID, params: { file: JSON.stringify(file) ?? String(file) }, droplet: name });
      }
      if (files.has(file)) throw dropletsError({ message: ENTRY_FILE_DUPLICATE, params: { file }, droplet: name });
      files.add(file);
    }
    return {
      props: (props ?? {}) as Record<string, unknown>,
      ...(url ? { host: url.href } : {}),
      ...(file === undefined ? {} : { file }),
    };
  });
}

/**
 * Runs the droplet's `transform` (one function or a list, in order) over its
 * rendered HTML, prerendered or live. Without one, the HTML is unchanged.
 */
export async function transformDroplet(name: string, event: TransformEvent): Promise<string> {
  const mod = await findEntry({ name })?.serverLoad?.();
  const transform = mod?.transform;
  if (!transform) return event.html;
  let html = event.html;
  for (const step of Array.isArray(transform) ? transform : [transform]) {
    const result: unknown = await step({ ...event, html });
    if (typeof result !== "string") {
      throw dropletsError({ message: TRANSFORM_RESULT_NOT_STRING, droplet: name, file: "+droplet.server.ts" });
    }
    html = result;
  }
  return html;
}

type TimeoutLeverInput = { signal: AbortSignal };

function timeoutLever({ signal }: TimeoutLeverInput): Promise<never> {
  const lever = whenTimedOut({ signal }).then((): never => {
    throw signal.reason;
  });
  // Nothing may race it (a load without promises): no unhandled rejection then.
  lever.catch(() => undefined);
  return lever;
}

type RunServerLoadInput = { name: string; event: LoadEvent; stamp: PromiseStamp | undefined };

async function runServerLoad({ name, event, stamp }: RunServerLoadInput): Promise<unknown> {
  const mod = await findEntry({ name })?.serverLoad?.();
  if (typeof mod?.load !== "function") return undefined;
  return settle({
    value: checkLoadResult(name, "+droplet.server.ts", await mod.load(event)),
    lever: timeoutLever({ signal: event.request.signal }),
    stamp,
  });
}

export type PromiseIds = { element: string; build: string };

type StampOfInput = { ids: PromiseIds | undefined; droplet: string; render: string };

function stampOf({ ids, droplet, render }: StampOfInput): PromiseStamp | undefined {
  return ids ? createStamp({ prefix: recordKey({ element: ids.element, build: ids.build, droplet, render }) }) : undefined;
}

/** What of the droplet failed, as the log names it. */
type FailedPart = { message: typeof DROPLET_LOAD_FAILED | typeof DROPLET_RENDER_FAILED; file: string | undefined };

const SERVER_LOAD: FailedPart = { message: DROPLET_LOAD_FAILED, file: "+droplet.server.ts" };

type ServerFailureInput = { name: string; error: unknown; part: FailedPart };

type ServerFailure = { failed: true; error: unknown };

/**
 * A load or the render threw: the error goes through `handleError` in
 * `+droplet.server.ts` and comes out as it leaves the server. Without
 * `+error.*`, or when `handleError` throws, there is nothing to show: unhandled.
 */
async function serverFailure({ name, error, part }: ServerFailureInput): Promise<ServerFailure> {
  console.error(formatMessage({ ...part, droplet: name }), error);
  const entry = findEntry({ name });
  if (!entry?.error) {
    throw new UnhandledDropletError({ droplet: name, message: ERROR_PAGE_MISSING, cause: error });
  }
  try {
    const mod = await entry.serverLoad?.();
    // Without a handleError of its own, a production server shows no more
    // than "Internal Error": what a driver or a query said stays in the log.
    const shown =
      typeof mod?.handleError !== "function" && !import.meta.env.DEV
        ? new DropletRenderError()
        : await runHandleError(name, "+droplet.server.ts", mod?.handleError, error);
    return { failed: true, error: toWireError(shown) };
  } catch (handleError) {
    throw new UnhandledDropletError({ droplet: name, message: HANDLE_ERROR_THREW, file: "+droplet.server.ts", cause: handleError });
  }
}

/**
 * The server load alone, for `_data` and fragments without HTML: `{ data }`,
 * or `{ failed, error }` once `handleError` in `+droplet.server.ts` ran.
 * `error()` and `redirect()` are thrown on, to be answered as they are.
 */
export async function loadDropletData(name: string, event: LoadEvent, options: { ids?: PromiseIds } = {}): Promise<DropletPayload> {
  try {
    // `_data` is a payload of its own: its promises get a render id of their own.
    const data = await runServerLoad({ name, event, stamp: stampOf({ ids: options.ids, droplet: name, render: createRenderId() }) });
    const wire = encodePayload({ value: data, what: "server data", droplet: name });
    return { data, wire, ...((await hasUniversalLoad({ name })) ? {} : { hasLoad: false }) };
  } catch (error) {
    if (isAnswer({ error, event })) throw error;
    return serverFailure({ name, error, part: SERVER_LOAD });
  }
}

/**
 * The lookup keys of the renders `entries` lists, after the schema: which
 * props, for which host, have a prerendered render. `vite dev` reads them;
 * it ignores `host` of the config, so an entry without `host` is
 * host-agnostic.
 */
export async function prerenderKeys(name: string): Promise<string[]> {
  const keys: string[] = [];
  for (const entry of await getEntries(name)) {
    const host = parseHost({ value: entry.host }) ?? undefined;
    keys.push(prerenderKey({ key: propsKey(await validateDropletProps(name, entry.props)), host }));
  }
  return keys;
}

type HasUniversalLoadInput = { name: string };

/** Whether `+droplet.ts` exports a `load`: without one, the component gets the server data as it is. */
async function hasUniversalLoad({ name }: HasUniversalLoadInput): Promise<boolean> {
  const mod = await findEntry({ name })?.load?.();
  return typeof mod?.load === "function";
}

/**
 * Runs the load of `+droplet.ts`, which shapes server data into the
 * component's `data`, settled.
 */
type RunUniversalLoadInput = { name: string; event: LoadEvent; serverData: unknown; stamp: PromiseStamp | undefined };

async function runUniversalLoad({ name, event, serverData, stamp }: RunUniversalLoadInput): Promise<unknown> {
  const mod = await findEntry({ name })?.load?.();
  if (typeof mod?.load !== "function") return serverData;
  const result = await mod.load({ host: event.host, props: event.props, data: serverData });
  return settle({ value: checkLoadResult(name, "+droplet.ts", result), lever: timeoutLever({ signal: event.request.signal }), stamp });
}

/** An action name as `?/name` gives it: a plain identifier, never a key of `Object.prototype`. */
const FORBIDDEN_ACTION_NAMES = new Set(["__proto__", "constructor", "prototype"]);

type PlainObjectOfInput = { value: unknown };

/**
 * `value` when it is an object literal: its prototype is `Object.prototype`
 * or `null`, nothing a class or a proxy chose. `null` otherwise.
 */
function plainObjectOf({ value }: PlainObjectOfInput): Record<string, unknown> | null {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return null;
  const proto: unknown = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null ? (value as Record<string, unknown>) : null;
}

/**
 * The form action `action` of a droplet: `"none"` when `+droplet.server.ts`
 * exports no `actions`, `"missing"` when it has no own function by that
 * name. Only the exported object's own keys count, so a name from the URL
 * never reaches anything else. `actions` must be a plain object.
 */
export async function findAction(name: string, action: string): Promise<Action | "none" | "missing"> {
  const mod = await findEntry({ name })?.serverLoad?.();
  if (mod?.actions === undefined) return "none";
  const actions = plainObjectOf({ value: mod.actions });
  if (!actions) {
    throw dropletsError({ message: ACTIONS_NOT_OBJECT, droplet: name, file: "+droplet.server.ts" });
  }
  if (!ACTION_NAME.test(action) || FORBIDDEN_ACTION_NAMES.has(action) || !Object.hasOwn(actions, action)) {
    return "missing";
  }
  const found = actions[action];
  return typeof found === "function" ? (found as Action) : "missing";
}

/**
 * What a render may carry besides the event: an action's result, as the
 * component's `form`; `encodeData` when `load`'s result goes into the HTML,
 * so it is checked against the payload contract then and only then.
 */
export type RenderOptions = { form?: unknown; encodeData?: boolean; ids?: PromiseIds };

/**
 * The full server-side chain: server load, then `+droplet.ts`, then the
 * renderer. A load or the render that throws gives `{ failed, error }`
 * instead, for the error page. Returns `null` for an unknown droplet.
 */
export async function renderDroplet(name: string, event: LoadEvent, options: RenderOptions = {}): Promise<RenderResult | null> {
  const entry = findEntry({ name });
  if (!entry?.component) return null;
  // A component that fails to import is the author's error, answered as one;
  // only a load or a render that throws reaches the error page.
  const module = await entry.component();

  let serverData: unknown;
  /** What runs now: a payload check counts as the load whose value it reads. */
  let part = SERVER_LOAD;
  const renderId = createRenderId();
  const stamp = stampOf({ ids: options.ids, droplet: name, render: renderId });
  try {
    serverData = await runServerLoad({ name, event, stamp });
    // Checked on every render, sent or not: a value that renders here never fails only later, through `_data`.
    const serverWire = encodePayload({ value: serverData, what: "server data", droplet: name });
    part = { message: DROPLET_LOAD_FAILED, file: entry.loadFile };
    const hasLoad = await hasUniversalLoad({ name });
    const data = await runUniversalLoad({ name, event, serverData, stamp });
    // Without a load the component gets the server data: its wire form is the one just checked.
    const dataWire = !hasLoad
      ? serverWire
      : options.encodeData
        ? encodePayload({ value: data, what: "load result", droplet: name })
        : undefined;
    part = { message: DROPLET_RENDER_FAILED, file: entry.file };
    const props = options.form === undefined ? { data } : { data, form: options.form };
    const { html, head, records } = await renderWith({
      renderer: entry.renderer,
      module,
      props,
      droplet: name,
      kind: "droplet",
      dropletProps: event.props,
      renderId,
    });
    if (import.meta.env.DEV) logger.debug("rendered droplet", { droplet: name, bodyLength: html.length });
    return {
      body: html,
      html,
      data,
      serverData,
      serverWire,
      ...(dataWire ? { dataWire } : {}),
      ...(hasLoad ? {} : { hasLoad: false as const }),
      renderId,
      ...recordsWireOf({ entry, records, droplet: name }),
      ...(head === undefined ? {} : { head }),
    };
  } catch (error) {
    if (isAnswer({ error, event })) throw error;
    return serverFailure({ name, error, part });
  }
}

/**
 * Renders the error page for an error as it left the server: through
 * `handleError` in `+droplet.ts` first, as the browser does. `props` are the
 * droplet's, for its `actionUrl()`. `null` when the droplet has no error page.
 */
export async function renderError(name: string, error: unknown, props: Record<string, unknown> = {}): Promise<RenderResult | null> {
  const entry = findEntry({ name });
  if (!entry?.error) return null;
  const module = await entry.error();
  let shown: unknown;
  try {
    const mod = await entry.load?.();
    shown = await runHandleError(name, "+droplet.ts", mod?.handleError, error);
  } catch (handleError) {
    throw new UnhandledDropletError({ droplet: name, message: HANDLE_ERROR_THREW, file: "+droplet.ts", cause: handleError });
  }
  const { html, head, records, renderId } = await renderWith({
    renderer: entry.renderer,
    module,
    props: { error: shown },
    droplet: name,
    kind: "error",
    dropletProps: props,
  });
  return { body: html, html, renderId, ...recordsWireOf({ entry, records, droplet: name }), ...(head === undefined ? {} : { head }) };
}

export { tokenNonce };
/** The payload encoder of this bundle, for the app (`DropletsAppOptions.encodePayload`). */
export { encodePayload };
export { tokens } from "virtual:droplets-config";

/** The public variables read at runtime, with their values now: `/index.js` hands them to the page. */
export function publicEnv(): Record<string, string | undefined> {
  return Object.fromEntries(publicEnvNames.map((name) => [name, readRuntimeEnv(name)]));
}

type OptionalExportInput = { module: object; name: string };

/**
 * An optional export, read by name: `hooks.handleError` written out makes
 * the bundler warn (IMPORT_IS_UNDEFINED) for every hooks file that leaves it out.
 */
function optionalExport({ module, name }: OptionalExportInput): unknown {
  return (module as Record<string, unknown>)[name];
}

/** The `handle` export of `src/hooks.server.ts`, when there is one. */
export function getHandle(): Handle | undefined {
  const handle = optionalExport({ module: hooks, name: "handle" });
  return typeof handle === "function" ? (handle as Handle) : undefined;
}

/** The `handleError` export of `src/hooks.server.ts`, when there is one. */
export function getHandleError(): HandleServerError | undefined {
  const handleError = optionalExport({ module: hooks, name: "handleError" });
  return typeof handleError === "function" ? (handleError as HandleServerError) : undefined;
}

/** The `importmap` export of `src/importmap.server.ts`, when there is one. */
export function getImportMap(): ImportMapHandler | undefined {
  const importmap = (importMapModule as { importmap?: unknown }).importmap;
  return typeof importmap === "function" ? (importmap as ImportMapHandler) : undefined;
}

/** The `+server.ts` answering `pathname`. */
export function matchApi(pathname: string): ApiMatch | null {
  return matchRoute({ routes: apiRoutes, pathname });
}
