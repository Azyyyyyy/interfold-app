// Safari 27.2 corrupts f32/f64 arguments on a strict-mode tail call into
// WebAssembly (WebKit 329421, CMP-10986). Skiko emits every wasm export as
// `export let name = (...a) => (name = loadedWasm._["name"])(...a)`, and that
// call is in tail position. A call inside `try` is not. Delete this once the
// Safari versions we ship to include WebKit 325593@main.

const TAIL_CALL_WRAPPER =
  /export let ([\w$]+) = \(\.\.\.a\) => \(\1 = loadedWasm\._\["\1"\]\)\(\.\.\.a\)/g;

// Concise-body arrow whose expression uses loadedWasm._ . Terser rewrites
// `_["name"]` to `_.name`, so this does not require the bracket form. A block
// body (`=>{ try { ... }`) does not match.
const REMAINING_TAIL_CALL = /=>\s*\([^;{}]*loadedWasm\._/g;

function rewriteSkikoTailCalls(source) {
  let count = 0;
  const code = source.replace(TAIL_CALL_WRAPPER, (_full, name) => {
    count++;
    return (
      "export let " +
      name +
      ' = (...a) => { try { return (' +
      name +
      ' = loadedWasm._["' +
      name +
      '"])(...a) } catch (e) { throw e } }'
    );
  });
  return { code: code, count: count };
}

function remainingTailCalls(source) {
  return source.match(REMAINING_TAIL_CALL) || [];
}

function skikoNoTailCallLoader(source) {
  const resource = this.resourcePath || "";
  const rewritten = rewriteSkikoTailCalls(source);
  const isSkikoModule = /(?:^|[\\/])skiko(?:-[^\\/]+)?\.mjs$/.test(resource);
  if (isSkikoModule && rewritten.count === 0 && source.indexOf("loadedWasm._") !== -1) {
    throw new Error(
      "skiko-no-tail-call-loader matched " +
        resource +
        " but found no `export let name = (...a) => (name = loadedWasm._[\"name\"])(...a)` wrappers. " +
        "Skiko changed the wasm export shape; Safari 27.2 would white-screen again (WebKit 329421)."
    );
  }
  return rewritten.code;
}

module.exports = skikoNoTailCallLoader;
module.exports.rewriteSkikoTailCalls = rewriteSkikoTailCalls;
module.exports.remainingTailCalls = remainingTailCalls;
module.exports.TAIL_CALL_WRAPPER = TAIL_CALL_WRAPPER;
module.exports.REMAINING_TAIL_CALL = REMAINING_TAIL_CALL;
