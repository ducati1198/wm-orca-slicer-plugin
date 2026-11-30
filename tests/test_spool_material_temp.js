// Offline self-test for the Spool editor's "temperature follows material" behaviour
// (B-xxx: on the vanilla-Klipper / ZR printer, changing the material dropdown in the
// Device tab's spool editor left the Nozzle temp box stuck at whatever it showed when
// the editor opened - the onchange handler (spMat) had an "if(ZRV)return;" guard that
// made it a no-op on exactly the printers that store an explicit temp per slot).
//
// Extracts the real spMat() function and the ZRT default-temperature table straight
// from wm_device.py (not a hand-copied duplicate), stubs just enough of the page's
// DOM ($ + two <input>-like objects) to drive it, and checks that selecting a new
// material updates the temp box on BOTH a factory printer (ZRV=false) and a vanilla/ZR
// printer (ZRV=true).
//
// Usage: node tests/test_spool_material_temp.js [/path/to/wm_device.py]
// Requires: node (no npm packages). Exits 1 and prints which check failed, 0 if all pass.
"use strict";
const fs = require("fs");
const path = require("path");
const vm = require("vm");

const target = process.argv[2] || path.join(__dirname, "..", "wm_device.py");
const src = fs.readFileSync(target, "utf8");

function extractArray(varName) {
  const marker = "var " + varName + "=";
  const start = src.indexOf(marker);
  if (start === -1) { console.error("FAIL: could not find " + marker + " in " + target); process.exit(1); }
  const end = src.indexOf(";", start);
  return src.slice(start, end + 1);
}

function extractFunction(fnName) {
  const marker = "function " + fnName + "(";
  const start = src.indexOf(marker);
  if (start === -1) { console.error("FAIL: could not find " + marker + " in " + target); process.exit(1); }
  // Balance braces from the first "{" after the marker to get the whole function body.
  let i = src.indexOf("{", start);
  let depth = 0, end = -1;
  for (; i < src.length; i++) {
    if (src[i] === "{") depth++;
    else if (src[i] === "}") { depth--; if (depth === 0) { end = i; break; } }
  }
  if (end === -1) { console.error("FAIL: could not balance braces for " + fnName); process.exit(1); }
  return src.slice(start, end + 1);
}

let failures = 0;
function check(name, cond, detail) {
  const ok = !!cond;
  console.log((ok ? "[PASS] " : "[FAIL] ") + name + (!ok && detail !== undefined ? "  ->  " + JSON.stringify(detail) : ""));
  if (!ok) failures++;
}

function makeCtx(zrv) {
  const spM = { value: "0" };
  const spN = { value: "" };
  const els = { spM: spM, spN: spN };
  const ctx = { ZRV: zrv, $: function (id) { return els[id]; } };
  vm.createContext(ctx);
  vm.runInContext(extractArray("ZRT") + "\n" + extractFunction("spMat"), ctx);
  return { ctx: ctx, spM: spM, spN: spN };
}

// Factory printer (ZRV=false): changing material must refresh the (read-only) temp box
// to the new material's default - this direction already worked before the fix.
(function () {
  const t = makeCtx(false);
  t.spM.value = "0"; // PLA -> 220
  t.ctx.spMat();
  check("factory (ZRV=false): PLA selected fills 220", t.spN.value === 220, t.spN.value);
  t.spM.value = "2"; // ABS -> 250
  t.ctx.spMat();
  check("factory (ZRV=false): switching to ABS updates to 250", t.spN.value === 250, t.spN.value);
})();

// Vanilla / ZR printer (ZRV=true): this is the reported bug. The temp box must ALSO
// follow the material dropdown here - before the fix, spMat() returned immediately
// and the box stayed at whatever it held from when the editor was opened.
(function () {
  const t = makeCtx(true);
  t.spN.value = 200; // simulates the editor having opened on an existing slot's saved temp
  t.spM.value = "2"; // user picks ABS in the dropdown -> default 250
  t.ctx.spMat();
  check("vanilla/ZR (ZRV=true): changing material updates the stuck temp box",
    t.spN.value === 250, { before: 200, after: t.spN.value, expected: 250 });

  t.spM.value = "6"; // PETG -> 240
  t.ctx.spMat();
  check("vanilla/ZR (ZRV=true): changing material again keeps following it",
    t.ctx.ZRT[parseInt(t.spM.value)] === t.spN.value, t.spN.value);
})();

console.log();
if (failures) {
  console.log(failures + " check(s) FAILED");
  process.exit(1);
}
console.log("ALL SPOOL MATERIAL-TEMPERATURE CHECKS PASSED");
