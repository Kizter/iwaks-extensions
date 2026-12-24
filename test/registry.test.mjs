import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { test } from "node:test";

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url));

test("the registry lists every extension as it was packed", () => {
  const { extensions } = JSON.parse(read("registry.json"));
  assert.deepEqual(extensions.map((e) => e.id).sort(), readdirSync(new URL("../extensions", import.meta.url)).sort());
  for (const entry of extensions) {
    const manifest = JSON.parse(read(`extensions/${entry.id}/manifest.json`));
    assert.equal(entry.version, manifest.version, `${entry.id}: pack it again`);
    const file = read(entry.url.split("/").pop());
    assert.equal(createHash("sha256").update(file).digest("hex"), entry.sha256);
  }
});
