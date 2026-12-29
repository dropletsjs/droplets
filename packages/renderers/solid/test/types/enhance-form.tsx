/** Read by `pnpm typecheck` alone: `enhanceDropletForm` as a ref, typed by the droplet's actions. */
import { enhanceDropletForm } from "../../src/form.ts";

type Actions = { add: { added: string }; remove: { removed: number } };

export function Forms() {
  let added = "";
  return (
    <>
      <form ref={enhanceDropletForm()} />
      <form ref={enhanceDropletForm({ action: "add", onResult: (result) => result.update() })} />
      <form ref={enhanceDropletForm<Actions>()} />
      <form
        ref={enhanceDropletForm<Actions>({
          action: "add",
          onResult: ({ type, data }) => {
            if (type !== "redirect") added = data.added;
          },
        })}
      />
      <form
        ref={enhanceDropletForm<Actions>(() => ({
          action: "add",
          onResult: ({ type, data }) => {
            if (type !== "redirect") added = data.added;
          },
        }))}
      />
      {/* @ts-expect-error */}
      <form ref={enhanceDropletForm<Actions>({ action: "ad" })} />
      {/* @ts-expect-error */}
      <form ref={enhanceDropletForm<Actions>(() => ({ action: "ad" }))} />
      <p>{added}</p>
    </>
  );
}
