import { mdsvex } from "mdsvex";
import postcss from "postcss";
import tailwind from "@tailwindcss/postcss";

export default {
  extensions: [".svelte", ".svx"],
  preprocess: [
    mdsvex({ extensions: [".svx"] }),
    {
      async style({ content, filename }) {
        const { css } = await postcss([tailwind()]).process(content, {
          from: filename
        });
        return { code: css };
      }
    }
  ]
};
