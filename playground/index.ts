import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { createResponse, root, text } from "@tally.paws/httptree";
import { cookies } from "@tally.paws/httptree-ext-cookies";
import { svelte } from "@tally.paws/httptree-ext-svelte";
import { ip } from "@tally.paws/httptree-ext-ip";

const tree = root()
.extend(cookies)
.extend(
  svelte({
    shell: ({ head, body }) =>
      `<!doctype html><html><head><meta charset="utf-8"><link rel="stylesheet" href="/assets/app.css">${head}</head><body class="p-8 font-sans">${body}</body></html>`
  })
)
.extend(ip);

import Hello from "./Hello.svelte";
import Doc from "./Doc.svx";

tree.get("/[[hi]]", (req) =>
  req.render(Hello, { label: req.params.hi ?? "test" })
);
tree.get("/doc", (req) => req.render(Doc));
tree.get("/assets/app.css", async () => {
  const { stdout } = await promisify(execFile)(process.execPath, ["css.mjs"], {
    env: { ...process.env, NODE_OPTIONS: "" }
  });
  return createResponse(stdout, 200, { "Content-Type": "text/css; charset=utf-8" });
});
tree.get("/ping", () => text("pong"));

tree.listen(3000);
console.log("http://localhost:3000");
