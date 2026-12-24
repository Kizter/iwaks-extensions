// Internet Archive (archive.org): 24-bit FLAC recordings that may be shared.
//
// The archive's search finds items, which are whole albums or concerts. Iwaks
// wants songs, so each item found is opened and its files become the results.

const SITE = "https://archive.org";
const ITEMS_PER_PAGE = 5;
// Iwaks stops a call after 30 seconds; show what is there before that.
const ENOUGH_MS = 18000;

// Only what its uploader or artist released for sharing: concerts from the Live
// Music Archive, and items with a licence. Items that can only be borrowed or
// sampled are left out.
const SHAREABLE = [
  "mediatype:(audio OR etree)",
  'format:"24bit Flac"',
  "(collection:etree OR licenseurl:*)",
  "-access-restricted-item:true",
].join(" AND ");

function search({ query, page }) {
  const words = query
    .replace(/["\\]/g, " ")
    .split(/\s+/)
    .filter((w) => /[\p{L}\p{N}]/u.test(w));
  if (words.length === 0) return { items: [], nextPage: null };

  // In quotes, so that words like OR and signs like : mean nothing special.
  const wanted = [SHAREABLE, ...words.map((w) => `"${w}"`)].join(" AND ");
  const fields = ["identifier", "title", "creator", "licenseurl", "collection"];
  const parameters = [
    `q=${encodeURIComponent(wanted)}`,
    ...fields.map((f) => `fl[]=${f}`),
    `rows=${ITEMS_PER_PAGE}`,
    `page=${page}`,
    "output=json",
  ];
  const { response } = getJson(`${SITE}/advancedsearch.php?${parameters.join("&")}`);
  if (!response) throw new Error("archive.org could not search for that");

  const start = Date.now();
  const found = [];
  let problem = null;
  for (const item of response.docs) {
    if (found.length > 0 && Date.now() - start > ENOUGH_MS) {
      log("archive.org is slow; some results were left out");
      break;
    }
    try {
      const { result } = getJson(`${SITE}/metadata/${item.identifier}/files`);
      found.push(...matching(songs(item, result ?? []), words));
    } catch (e) {
      // One broken item should not hide the others.
      problem = e;
    }
  }
  if (found.length === 0 && problem) throw problem;

  return {
    items: found.sort((a, b) => a.rank - b.rank).map((f) => f.song),
    nextPage: page * ITEMS_PER_PAGE < response.numFound ? page + 1 : null,
  };
}

function resolve({ id }) {
  const slash = id.indexOf("/");
  const identifier = id.slice(0, slash);
  const name = id.slice(slash + 1);
  const { metadata, files = [] } = getJson(`${SITE}/metadata/${identifier}`);
  const file = files.find((f) => f.name === name && isHiRes(f));
  if (!metadata || !file) throw new Error("this recording is not on archive.org any more");

  const options = [
    {
      id: "flac24",
      label: "FLAC 24-bit",
      format: "flac",
      bitDepth: 24,
      sampleRate: null, // Not listed; Iwaks reads it from the file.
      sizeBytes: number(file.size),
      url: download(identifier, name),
      headers: {},
    },
  ];
  const mp3 = files.find((f) => f.original === name && f.format === "VBR MP3" && !isPrivate(f));
  if (mp3) {
    options.push({
      id: "mp3",
      label: "MP3",
      format: "mp3",
      bitDepth: null,
      sampleRate: null,
      sizeBytes: number(mp3.size),
      url: download(identifier, mp3.name),
      headers: {},
    });
  }

  const cover = files.find(isCover);
  return {
    options,
    tags: {
      title: titleOf(file),
      artist: artistOf(file, metadata),
      album: albumOf(file, metadata),
      albumArtist: text(metadata.creator),
      trackNo: number(file.track),
      discNo: number(file.disc),
      year: number(text(metadata.date) ?? text(metadata.year)),
      genre: text(file.genre),
    },
    coverUrl: cover ? download(identifier, cover.name) : null,
  };
}

// ---------- reading what the archive says ----------

/** The 24-bit files of an item, in playing order. */
function songs(item, files) {
  return files
    .filter(isHiRes)
    .map((file) => ({ file, order: [folder(file), number(file.disc) ?? 0, number(file.track) ?? 0, file.name] }))
    .sort((a, b) => compare(a.order, b.order))
    .map(({ file }) => ({
      id: `${item.identifier}/${file.name}`,
      title: titleOf(file),
      artist: artistOf(file, item),
      album: albumOf(file, item),
      durationMs: duration(file.length),
      coverUrl: `${SITE}/services/img/${item.identifier}`,
      license: license(item),
      qualities: ["FLAC 24-bit"],
    }));
}

/**
 * Songs with every word in the title come first, then those where artist and
 * album help. When only the item's description matched, all its songs are kept.
 */
function matching(list, words) {
  const wanted = words.map(plain);
  const has = (...parts) => {
    const all = plain(parts.join(" "));
    return wanted.every((w) => all.includes(w));
  };
  const ranked = list.map((song) => ({
    song,
    rank: has(song.title) ? 0 : has(song.title, song.artist, song.album) ? 1 : 2,
  }));
  const good = ranked.filter((r) => r.rank < 2);
  return good.length > 0 ? good : ranked;
}

/** Without case and accents, and with one kind of apostrophe. */
function plain(value) {
  return value.normalize("NFD").replace(/\p{M}/gu, "").replace(/[‘’]/g, "'").toLowerCase();
}

function isHiRes(file) {
  return file.format === "24bit Flac" && !isPrivate(file);
}

function isPrivate(file) {
  return text(file.private) === "true";
}

/** A picture meant as the cover; other pictures may show anything. */
function isCover(file) {
  return (
    file.source === "original" &&
    /^(JPEG|PNG|Item Image)$/.test(file.format) &&
    /(cover|front|folder)[^/]*$/i.test(file.name)
  );
}

function titleOf(file) {
  // Concert lists end a title with `>` or `->` when the next song follows
  // without a pause.
  const title = text(file.title)?.replace(/\s*-?>\s*$/, "");
  return title || file.name.replace(/^.*\//, "").replace(/\.[^.]*$/, "");
}

function artistOf(file, item) {
  return text(file.artist) ?? text(file.creator) ?? text(item.creator);
}

/** For a concert the item's title names it best; its files often say a date only. */
function albumOf(file, item) {
  const concert = [item.collection].flat().includes("etree");
  return (concert ? null : text(file.album)) ?? text(item.title);
}

function license(item) {
  const url = text(item.licenseurl);
  if (!url) return "Live Music Archive, non-commercial use";
  if (/\/publicdomain\//.test(url)) return "Public domain";
  const [, kind, version] = url.match(/\/licenses\/([a-z-]+)\/([\d.]+)/) ?? [];
  return kind ? `CC ${kind.toUpperCase()} ${version}` : url;
}

/** Fields can be missing, empty, or a list. */
function text(value) {
  return [value].flat().filter(Boolean).join(", ") || null;
}

/** The number at the start: `3/12` is 3, `2019-04-26` is 2019. */
function number(value) {
  const n = parseInt(text(value), 10);
  return n >= 0 ? n : null;
}

/** `101.28` or `1:41` or `1:02:03`, in milliseconds. */
function duration(length) {
  const seconds = String(length ?? "")
    .split(":")
    .reduce((sum, part) => sum * 60 + parseFloat(part), 0);
  return seconds > 0 ? Math.round(seconds * 1000) : null;
}

function folder(file) {
  return file.name.slice(0, file.name.lastIndexOf("/") + 1);
}

function compare(a, b) {
  for (let i = 0; i < a.length; i++) {
    if (a[i] < b[i]) return -1;
    if (a[i] > b[i]) return 1;
  }
  return 0;
}

function download(identifier, name) {
  return `${SITE}/download/${identifier}/${name.split("/").map(encodeURIComponent).join("/")}`;
}

function getJson(url) {
  const { status, body } = http(url);
  if (status !== 200) throw new Error(`archive.org answered with error ${status}`);
  try {
    return JSON.parse(body);
  } catch {
    throw new Error("archive.org sent an answer that cannot be read");
  }
}
