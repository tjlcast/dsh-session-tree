import { build } from "esbuild";
import { writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const { name } = require("./package.json");
await build({
  entryPoints: ["host.ts"],
  outfile: "dist/host.js",
  bundle: true,
  platform: "node",
  format: "esm",
  packages: "external",
  sourcemap: true,
});
const browser = await build({
  entryPoints: ["client/index.tsx"],
  outfile: "dist/client.js",
  bundle: true,
  minify: true,
  write: false,
  platform: "browser",
  format: "cjs",
  jsx: "automatic",
  external: ["react", "react/jsx-runtime", "react-dom"],
  define: { "process.env.NODE_ENV": '"production"' },
});
await writeFile(
  "dist/client.js",
  `window.__ModuleLoader__.load({id:${JSON.stringify(name)},factory:(require)=>{const module={exports:{}};\n${browser.outputFiles[0].text}\nreturn module.exports;}});\n`,
);
