import { readFileSync } from "node:fs";
import vm from "node:vm";

/**
 * Loads an extension the way Iwaks does: plain JavaScript plus `http`,
 * `settings`, `storage` and `log`, and nothing from Node or a browser.
 * `answer(url)` stands for the internet and returns `{ status, body }`.
 */
export function load(id, answer, settings = {}) {
  const requests = [];
  const store = new Map();
  const context = vm.createContext({
    settings,
    http(url) {
      requests.push(url);
      const { status = 200, body } = answer(url);
      return { status, url, headers: {}, body: typeof body === "string" ? body : JSON.stringify(body) };
    },
    storage: {
      get: (key) => store.get(String(key)) ?? null,
      set: (key, value) => void store.set(String(key), String(value)),
      remove: (key) => void store.delete(String(key)),
    },
    log() {},
  });
  const source = new URL(`../extensions/${id}/index.js`, import.meta.url);
  vm.runInContext(readFileSync(source, "utf8"), context);
  // Answers leave Iwaks' sandbox as JSON too.
  const call = (name) => (args) => JSON.parse(JSON.stringify(context[name](args)));
  return { search: call("search"), resolve: call("resolve"), requests };
}

export function recorded(id, name) {
  return JSON.parse(readFileSync(new URL(`recorded/${id}/${name}.json`, import.meta.url), "utf8"));
}
