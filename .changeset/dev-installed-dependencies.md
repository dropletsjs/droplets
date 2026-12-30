---
"@dropletsjs/renderer-react": patch
"@dropletsjs/renderer-preact": patch
"@dropletsjs/renderer-hono-jsx": patch
"@dropletsjs/renderer-handlebars": patch
---

Under `vite dev`, with the packages installed from npm, React and Handlebars droplets did not start and went blank, Preact droplets that use hooks showed their error page, and Hono JSX droplets did not react to clicks. The renderers now list the dependencies Vite has to bundle for them, with `plugin: false` too. `vite build` was not affected.
