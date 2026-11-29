// The changelog page, src/content/docs/reference/changelog.md, written from
// @dropletsjs/droplets' CHANGELOG.md before astro runs (`pnpm docs:dev`,
// `pnpm docs:build`). Generated, never committed: the public packages version
// together, so that one CHANGELOG.md is the one source.
//
//   node scripts/changelog.mjs
import { readFile, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";

const OUT = fileURLToPath(new URL("../src/content/docs/reference/changelog.md", import.meta.url));
// CHANGELOG.md is not in the package's `files`; the workspace link resolves to its folder.
const SOURCE = fileURLToPath(new URL("CHANGELOG.md", import.meta.resolve("@dropletsjs/droplets/package.json")));
const REPO = "https://github.com/dropletsjs/droplets";

/** `<` and `>` outside code spans would be read as HTML. */
const escapeHtml = (text) =>
  text
    .split(/(`[^`]*`)/)
    .map((part, i) => (i % 2 ? part : part.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;")))
    .join("");

/** The page's body from CHANGELOG.md: without its title, each changeset's commit a link. */
export function changelogBody(source) {
  let inFence = false;
  const lines = [];
  for (const line of source.split("\n")) {
    if (/^\s*```/.test(line)) {
      inFence = !inFence;
      lines.push(line);
      continue;
    }
    if (inFence) {
      lines.push(line);
      continue;
    }
    if (/^# /.test(line)) continue;
    const heading = /^### (\w+) Changes$/.exec(line);
    if (heading) {
      lines.push(`### ${heading[1]} changes`);
      continue;
    }
    const entry = /^- ([0-9a-f]{7,40}): (.*)$/.exec(line);
    lines.push(entry ? `- [${entry[1]}](${REPO}/commit/${entry[1]}): ${escapeHtml(entry[2])}` : escapeHtml(line));
  }
  return lines.join("\n").trim();
}

export function changelogPage(source) {
  return [
    "---",
    "title: Changelog",
    'description: "What changed in each version of Droplets, newest first. The public packages version together, so one list covers them all."',
    "tableOfContents:",
    "  maxHeadingLevel: 2",
    "---",
    "",
    "The public packages (`@dropletsjs/*` and `create-droplets`) version together: one version number, one list.",
    `The release notes are also on [GitHub Releases](${REPO}/releases).`,
    "",
    changelogBody(source),
    "",
  ].join("\n");
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  await writeFile(OUT, changelogPage(await readFile(SOURCE, "utf8")));
  console.log("[changelog] src/content/docs/reference/changelog.md written from packages/droplets/CHANGELOG.md");
}
