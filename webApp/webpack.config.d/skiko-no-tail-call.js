// Rewrites Skiko's wasm export wrappers while webpack builds the useEsModules()
// bundle. webpack.config.d is inlined into the generated config, so this file
// closes over `config` and `__dirname` is that generated config's directory.
const fs = require("fs");
const path = require("path");

function findSkikoNoTailCallLoader() {
  const rel = path.join("webApp", "webpack", "skiko-no-tail-call-loader.js");
  let dir = __dirname;
  for (let i = 0; i < 14; i++) {
    const candidate = path.join(dir, rel);
    if (fs.existsSync(candidate)) return candidate;
    const parent = path.dirname(dir);
    if (parent === dir) break;
    dir = parent;
  }
  throw new Error(
    "Cannot find " + rel + " walking up from " + __dirname + ". Safari 27.2 Skiko workaround was not attached."
  );
}

const skikoNoTailCallLoaderPath = findSkikoNoTailCallLoader();
const skikoNoTailCall = require(skikoNoTailCallLoaderPath);

config.module = config.module || {};
config.module.rules = config.module.rules || [];
config.module.rules.push({
  test: /[\\/]skiko(?:-[^\\/]+)?\.mjs$/,
  enforce: "pre",
  use: [{ loader: skikoNoTailCallLoaderPath }],
});

class SkikoNoTailCallPlugin {
  apply(compiler) {
    compiler.hooks.thisCompilation.tap("SkikoNoTailCall", (compilation) => {
      compilation.hooks.processAssets.tap(
        {
          name: "SkikoNoTailCall",
          stage: compilation.constructor.PROCESS_ASSETS_STAGE_ANALYSE,
        },
        () => {
          const leftovers = [];
          for (const name of Object.keys(compilation.assets)) {
            if (!/\.(?:js|mjs)$/.test(name)) continue;
            const asset = compilation.assets[name];
            const source = asset.source().toString();
            const code = source.replace(/\n?\/\/# sourceMappingURL=[\s\S]*$/, "");
            const hits = skikoNoTailCall.remainingTailCalls(code);
            if (hits.length > 0) {
              leftovers.push(name + " (" + hits.length + ")");
            }
          }
          if (leftovers.length > 0) {
            compilation.errors.push(
              new Error(
                "Safari 27.2 tail-call wrappers are still in the wasm bundle: " +
                  leftovers.join(", ") +
                  ". Skiko wasm exports must call through try/catch (WebKit 329421)."
              )
            );
          }
        }
      );
    });
  }
}

config.plugins = config.plugins || [];
config.plugins.push(new SkikoNoTailCallPlugin());
