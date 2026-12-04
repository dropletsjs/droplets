/** A render's id: 12 random bytes, base64url (16 characters); `getRandomValues` also works on a page that is no secure context. */
export function createRenderId(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(12));
  return btoa(String.fromCharCode(...bytes))
    .replaceAll("+", "-")
    .replaceAll("/", "_");
}
