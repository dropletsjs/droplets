// @vitest-environment node
import { describe, expect, expectTypeOf, it } from "vitest";
import { type DropletContext, type DropletProps, handlebars } from "../src/index.ts";

type Loaded = {
  title: string;
  comments: Promise<string[]>;
  deep: { list: Array<Promise<number>>; at: Date; tags: Map<string, Promise<number>> };
};

describe("the Handlebars component types", () => {
  it("type data with each promise as its value, at any depth, as the renderer hands it", () => {
    expectTypeOf<DropletProps<Loaded>["data"]>().toEqualTypeOf<{
      title: string;
      comments: string[];
      deep: { list: number[]; at: Date; tags: Map<string, Promise<number>> };
    }>();
    expectTypeOf<DropletContext<Loaded>["data"]["comments"]>().toEqualTypeOf<string[]>();
  });

  it("are what ./$types imports for a Handlebars droplet", () => {
    expect(handlebars().componentTypes).toBe("@dropletsjs/renderer-handlebars");
  });
});
