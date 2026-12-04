import type { Transport } from "@dropletsjs/droplets";

// A class of the app's own, the case a transport is for: it reaches the browser as itself.
export class Money {
  readonly cents: number;
  readonly currency: string;

  constructor(cents: number, currency: string) {
    this.cents = cents;
    this.currency = currency;
  }

  format(): string {
    return `${(this.cents / 100).toFixed(2)} ${this.currency}`;
  }
}

export const transport: Transport = {
  Money: {
    encode: (value) => value instanceof Money && { cents: value.cents, currency: value.currency },
    decode: (json: { cents: number; currency: string }) => new Money(json.cents, json.currency),
  },
};

/** What a component shows of promise fields: each one's settled value, read synchronously, or "not a promise". */
export function promised(...values: unknown[]): string {
  return values
    .map((value) => {
      const marked = value as { then?: unknown; status?: unknown; value?: unknown } | null;
      return typeof marked?.then === "function" && marked.status === "fulfilled" ? String(marked.value) : "not a promise";
    })
    .join(" ");
}
