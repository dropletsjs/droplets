/** What a component shows of promise fields: each one's settled value, read synchronously, or "not a promise". */
export function promised(...values: unknown[]): string {
  return values
    .map((value) => {
      const marked = value as { then?: unknown; status?: unknown; value?: unknown } | null;
      return typeof marked?.then === "function" && marked.status === "fulfilled" ? String(marked.value) : "not a promise";
    })
    .join(" ");
}
