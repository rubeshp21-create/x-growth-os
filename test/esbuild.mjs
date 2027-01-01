import { createRequire } from "node:module";
import { dirname, join } from "node:path";

const require = createRequire(import.meta.url);
const esbuildPackageDir = dirname(require.resolve("esbuild/package.json"));

export const esbuildBin = join(
  esbuildPackageDir,
  "bin",
  process.platform === "win32" ? "esbuild.exe" : "esbuild"
);
