import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { compile } from "svelte/compiler";
import { child, type ChildConfig } from "./child.js";

type LoadResult = {
  format?: string;
  source?: string | Buffer;
  shortCircuit?: boolean;
};

type NextLoad = (url: string, context?: unknown) => Promise<LoadResult>;

const fileKey = 'Symbol.for("httptree.svelte.file")';

let config: ChildConfig | undefined;

export async function initialize(): Promise<void> {
  config = JSON.parse(await child());
}

export async function load(
  url: string,
  context: unknown,
  nextLoad: NextLoad
): Promise<LoadResult> {
  if (!config || !config.extensions.some((e) => url.endsWith(e)))
    return nextLoad(url, context);

  const filename = fileURLToPath(url);
  const source = config.preprocess
    ? await child(filename)
    : await readFile(filename, "utf8");

  const { js } = compile(source, {
    generate: "server",
    filename,
    css: "injected"
  });

  const name = /export default function (\w+)/.exec(js.code)?.[1];
  if (!name) {
    throw new Error(
      `httptree-ext-svelte: could not find the default export of ${filename}`
    );
  }

  const code = `${js.code}\nObject.defineProperty(${name}, ${fileKey}, { value: import.meta.url });\n`;

  return { format: "module", source: code, shortCircuit: true };
}
