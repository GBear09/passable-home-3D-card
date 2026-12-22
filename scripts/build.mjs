import esbuild from "esbuild";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, "..");

async function build() {
  const result = await esbuild.build({
    entryPoints: [path.join(root, "src", "passable-home-3d-card.js")],
    outfile: path.join(root, "passable-home-3d-card.js"),
    bundle: true,
    format: "esm",
    target: ["es2020"],
    minify: false,
    treeShaking: true,
    metafile: true,
    logLevel: "info",
  });

  // Also bundle local preview shim (includes lit locally so preview.html needs zero CDN)
  await esbuild.build({
    entryPoints: [path.join(root, "scripts", "preview-shim.js")],
    outfile: path.join(root, "preview-bundle.js"),
    bundle: true,
    format: "esm",
    target: ["es2020"],
    minify: false,
    logLevel: "info",
  }).catch(() => {
    // preview-shim may not exist yet during early scaffold
  });

  const outBytes = Object.values(result.metafile.outputs)[0]?.bytes || 0;
  console.log(`Built passable-home-3d-card.js (${(outBytes / 1024).toFixed(1)} KB)`);
}

build().catch((err) => {
  console.error(err);
  process.exit(1);
});
