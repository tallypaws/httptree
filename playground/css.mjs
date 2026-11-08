// for some STUPID reason tailwind decided to use synchronous module hooks that dont work with the svelte extention hook

import { readFile } from "node:fs/promises";
import postcss from "postcss";
import tailwind from "@tailwindcss/postcss";

const { css } = await postcss([tailwind()]).process(
  await readFile("app.css", "utf8"),
  { from: "app.css" }
);
process.stdout.write(css);
