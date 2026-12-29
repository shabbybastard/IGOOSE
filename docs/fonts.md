# Fonts

IGOOSE sets everything in **OpenMono** (SIL OFL, by Anomaly; a custom build of
Iosevka), which covers Latin (including German and Serbian diacritics) and
Cyrillic. English, German, Italian, Russian and Serbian need no extra face
beyond the Latin fallback (Instrument Sans) for punctuation OpenMono lacks.
Russian and Serbian also keep their own Sphere Text RU/SR faces in their font
stacks as a safety fallback.

Japanese, Chinese and Korean bring their own cut-down **Sphere Text** face,
made by `tools/fonts/` and committed under `src/assets/fonts/`:

- `text-<language>.woff2`, **Sphere Text**: the sentence and label face, to
  sit beside OpenMono. It also holds that language's own name as shown in the
  language switch, and each CJK option is set in its own face.

The shipped OpenMono files are in `src/assets/fonts/`; their source and licence are listed in `public/font-license.txt`.

## What "made" means

No glyph is drawn or corrected by hand. The face is **cut down**: it keeps
only the characters the language's dictionary uses, and those characters in
capitals, because labels are set in capitals. It also keeps only the weights
from 400 to 600.

A character the dictionary does not use (a device name, a label someone
typed) falls through to the system's fonts.

## Rebuilding

Needed whenever a translation uses a character it did not use before;
`pnpm test` fails until it is done.

```bash
pnpm fonts:chars   # writes tools/fonts/chars.json from the dictionaries
pnpm fonts:build   # fetches the sources and writes the fonts
```

`pnpm fonts:build` needs [uv](https://docs.astral.sh/uv/), which supplies
Python and the pinned fontTools. It is not part of `pnpm build` or of CI: the
fonts it writes are committed, like the two Latin ones. The sources are
pinned by URL and SHA-256 in `tools/fonts/sources.json` and cached, untracked,
in `tools/fonts/.cache/`.

The conversion has a test of its own, run with the same fontTools as the
build:

```bash
pnpm fonts:test
```

`tests/fonts.test.ts` does not take the tool's word for what it wrote. It
reads each font file's character map (`tests/woff2.ts`), the Latin ones
included, and holds every dictionary to that.

## The text face

Cut from the variable font, keeping the 400 to 600 range in one file. For
Japanese that is about 70 kB; three static files (400, 500 and 600) came to
121 kB together.

## Licences

Every source is under the SIL Open Font License 1.1. The faces made here are
Modified Versions in its terms, so they carry names of their own (Noto Sans
reserves the name "Source") and are distributed under the same licence.
`public/font-license.txt` lists each source and its copyright.
