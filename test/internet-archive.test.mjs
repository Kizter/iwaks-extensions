import assert from "node:assert/strict";
import { test } from "node:test";
import { load, recorded } from "./sandbox.mjs";

const ID = "internet-archive";

/** Answers of archive.org from 2026-12-25, shortened. */
function archive(url) {
  const { pathname } = new URL(url);
  if (pathname === "/advancedsearch.php") return { body: recorded(ID, "search") };
  const [, , identifier, files] = pathname.split("/");
  const item = recorded(ID, identifier);
  return { body: files ? { result: item.files } : item };
}

/** One made-up item with these files, found by any search. */
function item(files, metadata = {}) {
  const doc = { identifier: "one", title: "Album", creator: "Band", collection: ["etree"], ...metadata };
  return (url) => {
    if (url.includes("advancedsearch")) return { body: { response: { numFound: 1, docs: [doc] } } };
    return { body: url.endsWith("/files") ? { result: files } : { metadata: doc, files } };
  };
}
const flac = (name, more = {}) => ({ name, format: "24bit Flac", source: "original", ...more });

test("asks only for 24-bit items that may be shared", () => {
  const ia = load(ID, archive);
  ia.search({ query: 'piano OR "sonata: -', page: 2 });
  const asked = new URL(ia.requests[0]);
  assert.equal(asked.origin, "https://archive.org");
  assert.equal(
    asked.searchParams.get("q"),
    'mediatype:(audio OR etree) AND format:"24bit Flac" AND (collection:etree OR licenseurl:*)' +
      ' AND -access-restricted-item:true AND "piano" AND "OR" AND "sonata:"',
  );
  assert.equal(asked.searchParams.get("page"), "2");
});

test("turns the items found into songs", () => {
  const { items, nextPage } = load(ID, archive).search({ query: "piano sonata", page: 1 });
  assert.equal(nextPage, 2);
  assert.equal(items.length, 16);
  assert.deepEqual(items.find((s) => s.title === "Cats Under The Stars"), {
    id: "jrad2019-04-26.cmc621.cmc64.sbd.matrix.flac24/jrad2019-04-26.cmc621.cmc64.sbd.matrix-s1t03.flac",
    title: "Cats Under The Stars",
    artist: "Joe Russo's Almost Dead",
    album: "Joe Russo's Almost Dead Live at Mardi Gras World Ballroom on 2019-04-26",
    durationMs: 1644120,
    coverUrl: "https://archive.org/services/img/jrad2019-04-26.cmc621.cmc64.sbd.matrix.flac24",
    license: "Live Music Archive, non-commercial use",
    qualities: ["FLAC 24-bit"],
  });
  const licenses = new Set(items.map((s) => s.license));
  assert.ok(licenses.has("CC BY-NC-ND 4.0") && licenses.has("Public domain"));
});

test("puts songs with the words in the title first", () => {
  const search = (query) =>
    load(ID, item([flac("a.flac", { title: "Intro" }), flac("b.flac", { title: "Café del Mar" })]))
      .search({ query, page: 1 })
      .items.map((s) => s.title);
  assert.deepEqual(search("cafe MAR"), ["Café del Mar"]);
  assert.deepEqual(search("band mar"), ["Café del Mar"]);
  assert.deepEqual(search("band"), ["Intro", "Café del Mar"]);
  assert.deepEqual(search("only in the description"), ["Intro", "Café del Mar"]);
});

test("keeps the playing order and copes with missing details", () => {
  const files = [
    flac("d2/1.flac", { track: "1", title: "D" }),
    flac("d1/10. Last.flac", { track: "10" }),
    flac("d1/2.flac", { track: "2/10", title: "B", length: "1:02:03" }),
    flac("d1/1.flac", { track: "01", title: "A", length: "01:16" }),
    flac("d1/hidden.flac", { track: "3", private: "true" }),
    { name: "d1/1.mp3", format: "VBR MP3", original: "d1/1.flac" },
  ];
  const { items, nextPage } = load(ID, item(files, { creator: ["X", "Y"] })).search({ query: "q", page: 1 });
  assert.equal(nextPage, null);
  assert.deepEqual(
    items.map((s) => [s.title, s.artist, s.durationMs]),
    [["A", "X, Y", 76000], ["B", "X, Y", 3723000], ["10. Last", "X, Y", null], ["D", "X, Y", null]],
  );
});

test("searches for nothing without asking", () => {
  const ia = load(ID, archive);
  assert.deepEqual(ia.search({ query: ' "-" ', page: 1 }), { items: [], nextPage: null });
  assert.equal(ia.requests.length, 0);
});

test("one broken item does not hide the others, but total failure is reported", () => {
  const some = load(ID, (url) => (url.includes("/metadata/20221127/") ? { status: 503 } : archive(url)));
  assert.equal(some.search({ query: "piano", page: 1 }).items.length, 14);

  const none = load(ID, (url) => (url.includes("/metadata/") ? { status: 503 } : archive(url)));
  assert.throws(() => none.search({ query: "piano", page: 1 }), /error 503/);
  const page = load(ID, () => ({ body: "<html>" }));
  assert.throws(() => page.search({ query: "piano", page: 1 }), /cannot be read/);
  const refused = load(ID, () => ({ body: { error: "bad query" } }));
  assert.throws(() => refused.search({ query: "piano", page: 1 }), /could not search/);
});

test("offers the original and the MP3, with tags", () => {
  const ia = load(ID, archive);
  const [song] = ia.search({ query: "bagatelle", page: 1 }).items;
  const { options, tags, coverUrl } = ia.resolve({ id: song.id });
  assert.deepEqual(options.map((o) => [o.id, o.format, o.bitDepth]), [["flac24", "flac", 24], ["mp3", "mp3", null]]);
  assert.ok(options.every((o) => o.sizeBytes > 0));
  assert.equal(tags.title, 'Beethoven, "Fur Elise", or "Bagatelle number 25 in A minor"');
  assert.equal(tags.trackNo, 4);
  assert.equal(tags.year, 2023);
  assert.equal(coverUrl, null, "a photo is not a cover");
});

test("escapes file names and finds the cover", () => {
  const files = [
    flac("CD 1/100% #1?.flac", { size: "9" }),
    { name: "art/Front Cover.jpg", format: "JPEG", source: "original" },
  ];
  const { options, coverUrl } = load(ID, item(files)).resolve({ id: "one/CD 1/100% #1?.flac" });
  assert.equal(options.length, 1);
  assert.equal(options[0].url, "https://archive.org/download/one/CD%201/100%25%20%231%3F.flac");
  assert.equal(coverUrl, "https://archive.org/download/one/art/Front%20Cover.jpg");
});

test("says so when a recording is gone", () => {
  assert.throws(() => load(ID, () => ({ body: {} })).resolve({ id: "one/a.flac" }), /not on archive.org any more/);
  const hidden = item([flac("a.flac", { private: "true" })]);
  assert.throws(() => load(ID, hidden).resolve({ id: "one/a.flac" }), /not on archive.org any more/);
});
