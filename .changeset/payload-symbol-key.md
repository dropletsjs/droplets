---
"@dropletsjs/droplets": patch
---

A symbol key in a load's data, the server data or an action's result now fails with `payload-not-serializable`, naming the path of the object that holds it, as a symbol value already did. Before, the key was silently dropped.
