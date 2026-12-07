---
"@dropletsjs/droplets": patch
---

Breaking changes: a fragment's inline payloads (`<script data-droplet-payload="context">`, `"data"` and `"server"`) are plain JSON by default, `type="application/json"`, instead of base64 under `type="application/text"`. Every `<`, `>`, `&`, U+2028 and U+2029 in the JSON is written as its `\uXXXX` escape, so nothing in the data can end the script or open a comment, and the text parses with `JSON.parse` as it is. A host or test that decoded the payload text as base64 reads it as JSON now.

`fragmentDataEncoding: "base64"` in `droplets.config.ts` keeps the old form byte for byte, for a host or filter that rewrites the text of inline scripts; `"plain"` is the default, and any other value fails the build (`fragment-data-encoding-invalid`). A prerendered fragment is written with the build's value. `/index.js` reads both forms by the script's `type`, whatever the option says, so fragments cached from an earlier build still hydrate; a payload of any other `type` is logged as `inline-payload-unreadable`. The `data-droplet-context` attribute and the `x-droplet-props` header stay base64. `rendererConformance()` reads both forms.
