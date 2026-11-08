import { execFile } from "node:child_process";
import { promisify } from "node:util";

export type ChildConfig = { extensions: string[]; preprocess: boolean };

const childCode = `
import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { preprocess } from "svelte/compiler";

const file = resolve("svelte.config.js");
const config = existsSync(file)
  ? ((await import(pathToFileURL(file).href)).default ?? {})
  : {};
const filename = process.argv[1];

if (!filename) {
  process.stdout.write(JSON.stringify({
    extensions: config.extensions ?? [".svelte"],
    preprocess: !!config.preprocess
  }));
} else {
  const source = await readFile(filename, "utf8");
  process.stdout.write(
    config.preprocess
      ? (await preprocess(source, config.preprocess, { filename })).code
      : source
  );
}
`;

export async function child(...args: string[]): Promise<string> {
  const { stdout } = await promisify(execFile)(
    process.execPath,
    ["--input-type=module", "-e", childCode, ...args],
    { maxBuffer: 1 << 28, env: { ...process.env, NODE_OPTIONS: "" } }
  );
  return stdout;
}
