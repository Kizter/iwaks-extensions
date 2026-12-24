# Iwaks Extensions

Extensions for [Iwaks](https://github.com/Kizter/iwaks) 1.3.0 and newer. In
Iwaks, open **Repo** and add:

```
github.com/Kizter/iwaks-extensions
```

## Internet Archive

Searches [archive.org](https://archive.org) for 24-bit FLAC recordings. No
account needed.

It shows only what is marked as free to share: concerts from the
[Live Music Archive](https://archive.org/details/etree), whose artists allow
non-commercial trading, and items with a Creative Commons licence or marked as
public domain. The licence is shown with each result. Uploaders choose these
marks themselves, and nobody here checks them.

archive.org can be slow. A search opens several albums and may take 5 to 20
seconds.

## Make your own

Anyone can make a repo that Iwaks can add. The
[guide](https://github.com/Kizter/iwaks/blob/main/docs/extensions.md) has a
template to start from.

## Working on an extension

Each folder in `extensions/` has a `manifest.json`, an `index.js` and perhaps an
`icon.png`. Tests need Node.js 22 or newer and contact nothing:

```
npm test
```

The other steps use tools from the Iwaks source, here in a folder next to this
one. Run them from the Iwaks folder.

Try an extension against the real service, in Iwaks' own sandbox:

```
cargo run -p iwaks-extensions --example run -- ../iwaks-extensions/extensions/internet-archive search "dark star"
```

Pack everything after raising `version` in the manifest, then commit the new
`.iwx` file and `registry.json`. Keep the older `.iwx` files.

```
cargo run -p iwaks-extensions --example pack -- ../iwaks-extensions/extensions ../iwaks-extensions https://raw.githubusercontent.com/Kizter/iwaks-extensions/HEAD "Iwaks Extensions"
```
