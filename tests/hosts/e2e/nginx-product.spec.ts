import { expect, HOST, test } from "./record.ts";

/**
 * examples/hosts/nginx's product page asks the product fragment first
 * (`auth_request /_product-check`), and auth_request makes any answer but a
 * 2xx, 401 or 403 a 500. Only on that host: the others read the fragment's
 * status in code.
 */
test.skip(!HOST.startsWith("nginx"), "the nginx host only");

const PRODUCT_LINK = /\/product\/([a-z0-9-]+)\?v=[0-9a-f]{10}/;

test("the product page answers what the shop answers, never a 500", async ({ browser, baseURL }) => {
  const context = await browser.newContext({ baseURL });
  const get = (path: string) => context.request.get(path, { maxRedirects: 0 });
  const gallery = await (await get("/gallery")).text();
  const slug = PRODUCT_LINK.exec(gallery)?.[1];
  expect(slug, "a product link on the gallery").toBeDefined();

  // A malformed `v` is dropped, as if the link had none: the page for a known slug, a 404 otherwise.
  const malformed = await get(`/product/${slug}?v=abc`);
  expect(malformed.status()).toBe(200);
  expect(await malformed.text()).not.toContain('<p class="shop-unavailable">');
  const unknownMalformed = await get("/product/no-such-thing?v=abc");
  expect(unknownMalformed.status()).toBe(404);
  expect(await unknownMalformed.text()).toContain("This product does not exist.");

  // A slug past the shop's 80 characters: its 400 lets the page go ahead.
  expect((await get(`/product/${"a".repeat(81)}`)).status()).not.toBe(500);

  // The other answers stay as they were.
  expect((await get("/product/no-such-thing")).status()).toBe(404);
  expect((await get("/product/no-such-thing?v=0123456789")).status()).toBe(404);
  const old = await get(`/product/${slug}?v=0123456789&order=newest`);
  expect(old.status()).toBe(302);
  expect(old.headers()["location"]).toBe(`/product/${slug}?order=newest`);
  expect((await get(`/product/${slug}`)).status()).toBe(200);
  await context.close();
});
