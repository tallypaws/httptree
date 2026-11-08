/**
 * svelte 5 pages for httptree
 *
 * > [!NOTE]
 * > this is svelte 5 ONLY, other svelte versions may not work properly or at all (it's untested)
 *
 * `@tally.paws/httptree-ext-svelte`
 *
 * ```sh
 * node --import @tally.paws/httptree-ext-svelte/register app.js
 * ```
 *
 * ```ts
 * import { root } from "@tally.paws/httptree";
 * import { svelte } from "@tally.paws/httptree-ext-svelte";
 * import UserPage from "./User.svelte";
 *
 * const tree = root().extend(
 *   svelte({
 *     shell: ({ head, body }) =>
 *       `<!doctype html><html><head><meta charset="utf-8">${head}</head><body>${body}</body></html>`
 *   })
 * );
 *
 * tree.get("/users/[id]", async (req) =>
 *   req.render(UserPage, { user: await db.user(req.params.id) })
 * );
 * ```
 *
 * ## preprocessors
 *
 * add a `svelte.config.js` in your project
 * only `extensions` and `preprocess` are used and anything else in the config is ignored
 *
 * ```sh
 * npm i -D mdsvex postcss tailwindcss @tailwindcss/postcss
 * ```
 *
 * ```js
 * import { mdsvex } from "mdsvex";
 * import postcss from "postcss";
 * import tailwind from "@tailwindcss/postcss";
 *
 * export default {
 *   // files with these extensions are loaded as svelte components
 *   extensions: [".svelte", ".svx"],
 *   preprocess: [
 *     // https://github.com/pngwn/mdsvex
 *     mdsvex({ extensions: [".svx"] }),
 *     // needed for tailwind syntax in <style> elements
 *     {
 *       async style({ content, filename }) {
 *         const { css } = await postcss([tailwind()]).process(content, { from: filename });
 *         return { code: css };
 *       }
 *     }
 *   ]
 * };
 * ```
 * @packageDocumentation
 */

import { createHash } from "node:crypto";
import { dirname } from "node:path";
import { fileURLToPath } from "node:url";
import {
  createResponse,
  defineExtension,
  error,
  html,
  type Extension,
  type TreeResponse
} from "@tally.paws/httptree";
import type { Component, ComponentProps } from "svelte";
import { compile } from "svelte/compiler";
import { render as renderToString } from "svelte/server";
import { child, type ChildConfig } from "./child.js";

let configInfo: Promise<ChildConfig> | undefined;

/** options for {@link svelte} */
export interface SvelteOptions {
  /**
   * wraps what svelte rendered into a full html page
   *
   * @example
   * ```ts
   * shell: ({ head, body }) => `<!doctype html><html><head>${head}</head><body>${body}</body></html>`
   * ```
   */
  shell(parts: { head: string; body: string }): string;
  /**
   * url path the client bundles are served under
   * @default "/_svelte"
   */
  prefix?: string;
  /**
   * hydrate pages in the browser, `false` sends plain server html with no js
   * can be changed per page in {@link RenderOptions}
   * @default true
   */
  hydrate?: boolean;
}

/** options for `req.render` */
export interface RenderOptions {
  /**
   * @default 200
   */
  status?: number;
  /** extra response headers */
  headers?: Record<string, string>;
  /** overrides the `hydrate` of {@link SvelteOptions} for this page */
  hydrate?: boolean;
}

type RenderArgs<C extends Component<any, any, any>> =
  {} extends ComponentProps<C>
    ? [props?: ComponentProps<C>, opts?: RenderOptions]
    : [props: ComponentProps<C>, opts?: RenderOptions];

/** what the {@link svelte} extension adds to every request */
export interface SvelteRequest {
  /**
   * renders a component to a full html page
   *
   * > [!WARNING]
   * > with hydration on, props are sent to the browser as json so they have to be serializable
   * > anything non serializable will throw
   *
   * @example
   * ```ts
   * tree.get("/users/[id]", async (req) =>
   *   req.render(UserPage, { user: await db.user(req.params.id) })
   * );
   * ```
   */
  render<C extends Component<any, any, any>>(
    Page: C,
    ...args: RenderArgs<C>
  ): Promise<TreeResponse>;
}

const fileKey = Symbol.for("httptree.svelte.file");

const mountId = "__svelte";
const propsId = "__svelte_props";

function safeJSON(value: unknown): string {
  return (JSON.stringify(value) ?? "null")
    .replace(/</g, "\\u003c")
    .replace(/\u2028/g, "\\u2028")
    .replace(/\u2029/g, "\\u2029");
}

function fileOf(Page: Component<any, any, any>): string {
  const url = (Page as any)[fileKey] as string | undefined;
  if (!url) {
    throw new TypeError(
      "httptree-ext-svelte: cant hydrate component, it was not loaded by the register hook \n" +
        "run node with `--import @tally.paws/httptree-ext-svelte/register`"
    );
  }
  return url;
}

/**
 * svelte 5 pages, adds `req.render(Component, props)`
 *
 * server rendering needs node to be able to import `.svelte` files, run node with
 * `--import @tally.paws/httptree-ext-svelte/register`
 *
 * @example
 * ```ts
 * const tree = root().extend(svelte({ shell: ({ head, body }) => `<!doctype html><html><head>${head}</head><body>${body}</body></html>` }));
 * tree.get("/", (req) => req.render(Home));
 * ```
 */

export function svelte(options: SvelteOptions): Extension<SvelteRequest> {
  const prefix = (options.prefix ?? "/_svelte").replace(/\/+$/, "");

  const bundles = new Map<string, string>();
  const built = new Map<string, Promise<string>>();

  async function build(fileUrl: string): Promise<string> {
    const [{ build: esbuild }, plugin] = await Promise.all([
      import("esbuild"),
      import("esbuild-svelte")
    ]);
    const sveltePlugin = plugin.default as unknown as (
      opts: object
    ) => import("esbuild").Plugin;
    const file = fileURLToPath(fileUrl);
    const config = (await (configInfo ??= child().then(
      JSON.parse
    ))) as ChildConfig;
    const others = config.extensions.filter((e) => e !== ".svelte");
    const result = await esbuild({
      stdin: {
        contents: [
          `import { hydrate } from "svelte";`,
          `import Page from ${JSON.stringify(file)};`,
          `const props = JSON.parse(document.getElementById("${propsId}").textContent);`,
          `hydrate(Page, { target: document.getElementById("${mountId}"), props });`
        ].join("\n"),
        resolveDir: dirname(file),
        loader: "js"
      },
      bundle: true,
      format: "esm",
      platform: "browser",
      minify: true,
      write: false,
      conditions: ["svelte", "browser"],
      mainFields: ["svelte", "browser", "module", "main"],
      plugins: [
        {
          name: "httptree-svelte-extensions",
          setup(b) {
            if (!others.length) return;
            const filter = new RegExp(
              `(${others.map((e) => e.replace(/\./g, "\\.")).join("|")})$`
            );
            b.onLoad({ filter }, async ({ path }) => {
              const code = await child(path);
              const { js } = compile(code, { filename: path, css: "injected" });
              return {
                contents: js.code,
                loader: "js",
                resolveDir: dirname(path)
              };
            });
          }
        },
        sveltePlugin({
          compilerOptions: { css: "injected" },
          preprocess: config.preprocess
            ? {
                markup: async ({ filename }: { filename: string }) => ({
                  code: await child(filename!)
                })
              }
            : undefined
        })
      ],
      logLevel: "silent"
    });
    const code = result.outputFiles[0].text;
    const name = `${createHash("sha1").update(code).digest("hex").slice(0, 12)}.js`;
    bundles.set(name, code);
    return name;
  }

  function bundleFor(fileUrl: string): Promise<string> {
    let job = built.get(fileUrl);
    if (!job) {
      job = build(fileUrl);
      job.catch(() => built.delete(fileUrl));
      built.set(fileUrl, job);
    }
    return job;
  }

  return defineExtension({
    name: "svelte",
    request: {
      async render(
        Page: Component<any, any, any>,
        props?: Record<string, unknown>,
        opts: RenderOptions = {}
      ): Promise<TreeResponse> {
        const { head, body } = renderToString(Page as any, { props });
        const hydrate = opts.hydrate ?? options.hydrate ?? true;

        let fullHead = head;
        let fullBody = body;

        if (hydrate) {
          const name = await bundleFor(fileOf(Page));
          fullHead += `<script type="module" src="${prefix}/${name}"></script>`;
          fullBody =
            `<div id="${mountId}">${body}</div>` +
            `<script type="application/json" id="${propsId}">${safeJSON(props ?? {})}</script>`;
        }

        return html(options.shell({ head: fullHead, body: fullBody }), {
          status: opts.status,
          headers: opts.headers
        });
      }
    } as SvelteRequest,
    setup(root) {
      root.get(`${prefix}/[file]` as "/[file]", (req) => {
        const code = bundles.get(req.params.file);
        if (code === undefined) throw error.notFound();
        return createResponse(code, 200, {
          "Content-Type": "text/javascript; charset=utf-8",
          "Cache-Control": "public, max-age=31536000, immutable"
        });
      });
    }
  });
}
