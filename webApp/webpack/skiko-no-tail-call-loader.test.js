const test = require("node:test");
const assert = require("node:assert/strict");
const vm = require("node:vm");
const {
  rewriteSkikoTailCalls,
  remainingTailCalls,
} = require("./skiko-no-tail-call-loader.js");

const PAINT =
  'export let org_jetbrains_skia_Paint__1nSetColor = (...a) => (org_jetbrains_skia_Paint__1nSetColor = loadedWasm._["org_jetbrains_skia_Paint__1nSetColor"])(...a)';
const DOLLAR =
  'export let $foo = (...a) => ($foo = loadedWasm._["$foo"])(...a)';

test("rewrites every Skiko wasm export out of tail position", () => {
  const source = ["export let loadedWasm = null;", PAINT, DOLLAR].join("\n");
  const result = rewriteSkikoTailCalls(source);
  assert.equal(result.count, 2);
  assert.equal(remainingTailCalls(result.code).length, 0);
  assert.match(
    result.code,
    /export let org_jetbrains_skia_Paint__1nSetColor = \(\.\.\.a\) => \{ try \{ return \(org_jetbrains_skia_Paint__1nSetColor = loadedWasm\._\["org_jetbrains_skia_Paint__1nSetColor"\]\)\(\.\.\.a\) \} catch \(e\) \{ throw e \} \}/
  );
  assert.match(
    result.code,
    /export let \$foo = \(\.\.\.a\) => \{ try \{ return \(\$foo = loadedWasm\._\["\$foo"\]\)\(\.\.\.a\) \} catch \(e\) \{ throw e \} \}/
  );
  assert.match(result.code, /export let loadedWasm = null;/);
});

test("the rewritten export still returns and still caches the wasm function", () => {
  const { code } = rewriteSkikoTailCalls(PAINT);
  const seen = [];
  const wasmFn = (...args) => {
    seen.push(args);
    return args[0] + 1;
  };
  const context = {
    loadedWasm: { _: { org_jetbrains_skia_Paint__1nSetColor: wasmFn } },
    result1: 0,
    result2: 0,
    cached: null,
  };
  vm.createContext(context);
  vm.runInContext(
    code.replace("export let ", "let ") +
      "\nresult1 = org_jetbrains_skia_Paint__1nSetColor(1, 2);" +
      "\nresult2 = org_jetbrains_skia_Paint__1nSetColor(3);" +
      "\ncached = org_jetbrains_skia_Paint__1nSetColor;",
    context
  );
  assert.equal(context.result1, 2);
  assert.equal(context.result2, 4);
  assert.deepEqual(seen, [[1, 2], [3]]);
  assert.equal(context.cached, wasmFn);
});

test("a thrown wasm error still rejects the caller", () => {
  const { code } = rewriteSkikoTailCalls(PAINT);
  const context = {
    loadedWasm: {
      _: {
        org_jetbrains_skia_Paint__1nSetColor: () => {
          throw new Error("skia");
        },
      },
    },
  };
  vm.createContext(context);
  assert.throws(
    () =>
      vm.runInContext(
        code.replace("export let ", "let ") + "\norg_jetbrains_skia_Paint__1nSetColor(0);",
        context
      ),
    /skia/
  );
});

test("flags a concise tail call after terser turns the bracket into a property", () => {
  const minified =
    'export let org_jetbrains_skia_Paint__1nSetColor=(..._)=> (org_jetbrains_skia_Paint__1nSetColor=loadedWasm._.org_jetbrains_skia_Paint__1nSetColor)(..._);';
  const safe =
    'export let org_jetbrains_skia_Paint__1nSetColor=(..._)=>{try{return(org_jetbrains_skia_Paint__1nSetColor=loadedWasm._.org_jetbrains_skia_Paint__1nSetColor)(..._)}catch(_){throw _}};';
  assert.equal(remainingTailCalls(PAINT).length, 1);
  assert.equal(remainingTailCalls(minified).length, 1);
  assert.equal(remainingTailCalls(safe).length, 0);
  assert.equal(remainingTailCalls(rewriteSkikoTailCalls(PAINT).code).length, 0);
});

test("does not rewrite unrelated loadedWasm calls", () => {
  const source = "export const f = (...a) => loadedWasm._['other'](...a)\n";
  const result = rewriteSkikoTailCalls(source);
  assert.equal(result.count, 0);
  assert.equal(result.code, source);
});
