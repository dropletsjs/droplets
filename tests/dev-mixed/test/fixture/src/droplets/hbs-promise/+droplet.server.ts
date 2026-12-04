/** Promise fields, top level and nested: the template gets their values. */
export const load = () => ({ greeting: Promise.resolve("Handlebars waits for"), deep: { list: [Promise.resolve("the host")] } });
