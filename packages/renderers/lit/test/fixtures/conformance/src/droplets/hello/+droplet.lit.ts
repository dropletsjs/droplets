import { html } from "lit";
import { until } from "lit/directives/until.js";
import { DropletElement } from "@dropletsjs/renderer-lit/element";
import { promised } from "../../lib/promised.ts";

export const ssr = true;
export const hydrate = true;

export default class Hello extends DropletElement<{
  data: { greeting: string; kinds: string; later: Promise<string>; deep: { list: Promise<string>[] } };
}> {
  static override properties = { clicks: { state: true } };
  declare clicks: number;

  constructor() {
    super();
    this.clicks = 0;
  }

  override render() {
    return html`<section>
      <h1 data-testid="greeting">${this.data.greeting}</h1>
      <p data-testid="kinds">${this.data.kinds}</p>
      <p data-testid="promised">${promised(this.data.later, this.data.deep.list[0])}</p>
      <p data-testid="awaited">${until(this.data.later, "waiting")}</p>
      <button data-testid="count" @click=${() => this.clicks++}>${this.clicks}</button>
      <div data-testid="children"><slot></slot></div>
    </section>`;
  }
}
