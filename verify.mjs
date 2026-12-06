import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { runInNewContext } from "node:vm";

const plugin = JSON.parse(readFileSync(new URL("./plugin.json", import.meta.url), "utf8"));
const spec = plugin.pluginFunctions[0];
const source = readFileSync(new URL(spec.codeFile, import.meta.url), "utf8");
const params = {model: "synthetic-product-demo", previous: "older", current: "newer"};
const previous = JSON.parse(readFileSync(new URL("./fixtures/previous.json", import.meta.url), "utf8"));
const current = JSON.parse(readFileSync(new URL("./fixtures/current.json", import.meta.url), "utf8"));
const document = (id, contents, mime = "application/json") =>
  ({id, url: `data:${mime};base64,${Buffer.from(typeof contents === "string" ? contents : JSON.stringify(contents)).toString("base64")}`});

function call(earlier = previous, later = current, args = params, attachments) {
  const context = { atob, TextDecoder, args, resources: {
    attachments: attachments ?? [document("older", earlier), document("newer", later)],
  }};
  const result = runInNewContext(`${source}\n${spec.openaiSpec.name}(args, {}, resources)`, context, {timeout: 2000});
  return JSON.parse(JSON.stringify(result));
}

test("manifest matches the documented offline JavaScript attachment contract", () => {
  assert.equal(plugin.id, plugin.uuid);
  assert.equal(plugin.authenticationType, "AUTH_TYPE_NONE");
  assert.deepEqual(plugin.permissions, ["read_chat_attachments"]);
  assert.equal(spec.implementationType, "javascript");
  assert.equal(spec.networkAccess, false);
  assert.equal(spec.outputType, "respond_to_ai");
  assert.equal(spec.openaiSpec.parameters.properties.previous.type, "typingmind-attachment");
  assert.equal(spec.openaiSpec.parameters.properties.current.type, "typingmind-attachment");
});
test("reports changed recorded rates and preserves the input-image fee", () => {
  const result = call();
  assert.equal(result.changeCount, 1);
  assert.equal(result.changes[0].previous.amount, "0.250000");
  assert.equal(result.changes[0].current.amount, "0.280000");
  assert.equal(result.changes[0].current.inputImageFee.amount, "0.012000");
  assert.equal(result.changes[0].condition.when.audio, false);
});
test("handles added and removed pricing conditions", () => {
  const changed = structuredClone(current);
  changed.models[0].prices[0].resolution = "1080p";
  assert.deepEqual(call(previous, changed).changes.map(({change}) => change).sort(), ["added", "removed"]);
});
test("equivalent decimal strings and reordered conditions do not create false changes", () => {
  const changed = structuredClone(current);
  changed.models[0].prices[0].amount = "00.28";
  changed.models[0].prices[0].inputImageFee.amount = "0.012";
  changed.models[0].prices[0].when = {quality: "standard", audio: false};
  assert.equal(call(current, changed).changeCount, 0);
});
test("rejects ambiguous conditions, currency mismatches and unknown model", () => {
  const duplicate = structuredClone(current);
  duplicate.models[0].prices.push(duplicate.models[0].prices[0]);
  assert.throws(() => call(previous, duplicate), /same conditions/);
  assert.throws(() => call(previous, {...current, currency: "EUR"}), /same currency/);
  assert.throws(() => call(previous, current, {...params, model: "unknown"}), /one matching model/);
});
test("rejects malformed, remote, oversized and unselected attachments", () => {
  assert.throws(() => call("invalid"), /valid UTF-8 JSON/);
  assert.throws(() => call(previous, current, params, [{id:"older", url:"https://example.com/private.json"}]), /offline plugin/);
  assert.throws(() => call(" ".repeat(2 * 1024 * 1024 + 1)), /2 MiB/);
  assert.throws(() => call(previous, current, {...params, previous:"newer"}), /different JSON/);
  const accepted = [document("older", previous, "application/json;charset=utf-8"), document("newer", current)];
  assert.equal(call(previous, current, params, accepted).changeCount, 1);
});
