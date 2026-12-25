# Changelog

All notable changes to this project will be documented in this file.

## [0.11.2] - 2026-12-26

### Changed

- Dependencies: `@normativepdf/recover` 0.2.3 → 0.3.0 (normativepdf stays at 0.15.0). recover
  0.3.0 adds `afterEof` to `DocumentScope` — the bytes and `N G obj` found after the `%%EOF`
  that follows the last `startxref` (pdf-reader-mcp#151). What this package returns does not
  change: `scope` in a report still carries the same eleven items, and `afterEof` is not among
  them. recover 0.3.0 was compared with 0.2.3 on normativepdf's corpus (2,914 files): the
  cross-reference table, the trailer and every other `scope` item are the same in every file.
- Why now: pdf-verify-mcp moves to recover 0.3.0 to read `afterEof`. With this package pinned to
  0.2.3, pdf-verify-mcp would carry two copies of recover.

## [0.11.1] - 2026-12-24

### Changed

- **The structure tree is read through normativepdf's `readStructTree`** (normativepdf 0.15.0,
  ADR-0011 stage 2; pdf-reader-mcp#77). The walk this package carried since 0.10.0 in
  `src/facts/logical-structure.ts` is gone. What CT-STRUCT-5, -6 and -7 count is unchanged:
  whether `/Pg` is there is still read from the dictionary itself, and an ancestor's `/Pg` is
  still not applied.
  - Checked against 0.11.0 on 2,936 files (this repository's fixtures, veraPDF-corpus,
    pdf20examples and S1000D Issue 4.2; 598 with a structure tree root, 206,138 structure
    elements, 124,488 content items compared): `scripts/golden.mjs diff` reports no difference,
    and every `struct.*` fact has the same value in every file.
  - Where the two walks differ, on files none of the above has: a `/Type /MCR` or `/Type /OBJR`
    dictionary directly in the root's `/K` is no longer counted as a walked element; a
    marked-content reference whose `/MCID` or `/Type` is an indirect reference is now followed;
    nothing deeper than 256 levels is read.
  - Extracting the logical-structure facts of S1000D Issue 4.2 takes 3.1–3.4 s where 0.11.0 took
    2.6–3.1 s (Linux x64).
- Dependencies: normativepdf 0.14.0 → 0.15.0, `@normativepdf/recover` 0.2.2 → 0.2.3.

## [0.11.0] - 2026-12-24

### Added

- **CT-STRUCT-7: a structure element that holds a content item in `/K` is the element the
  structural parent tree names for that MCID** (ISO 32000-2 §14.7.5.4, R-14.7.5.4-7, -8, -19;
  pdf-verify-mcp#85).
  - For every MCID in a structure element's `/K` (an integer, or a marked-content reference), the
    content stream is found (`/Stm`, else the `/Pg` of the reference, else the `/Pg` of the
    element), its `/StructParents` key is looked up in the parent tree, and the array element at
    index MCID is compared with the structure element. It is counted in the same walk as
    CT-STRUCT-5 and CT-STRUCT-6.
  - **No clause forbids two structure elements from holding the same MCID in so many words.** The
    constraint is derived: the array element at index MCID "shall" be the parent structure
    element of that sequence, and one array position holds one reference, so a second element
    that claims the same MCID cannot satisfy it. The failure carries this as a note.
  - New facts `struct.contentItems.notNamedByParentTree` (judged), and
    `struct.contentItems.compared` and `struct.contentItems.notCompared` (observations).
- **What it now detects:** several structure elements that hold the same MCID of the same content
  stream (S1000D Issue 4.2 has 3,030 such content items on pages 824, 1784 and 1199, where a list
  subtree is written once per item); a parent tree array that names another element.
- **What it still does not detect:** the other direction (an array element that names a structure
  element whose `/K` does not hold that MCID); whether the MCID exists in the content stream;
  object references (`/StructParent`). A content item that cannot be compared is not a failure:
  the element is a direct object, no `/Pg` decides the page (CT-STRUCT-5, -6), the content stream
  has no `/StructParents`, the key is not in the parent tree (CT-STRUCT-1) or its value is not an
  array.
- New specimen `synthetic-struct-claim-bad`. `synthetic-struct-pg-good` and
  `synthetic-struct-pg-bad` were rebuilt: in 0.10.0 two of their elements held MCID 2 of page 1,
  a mistake in the generator that CT-STRUCT-7 would have reported. Their CT-STRUCT-5 and
  CT-STRUCT-6 results are the same.
- **Measured (2026-12-24), 0.10.0 against this change:**
  - Corpus, 2,936 specimens (fixtures 22, veraPDF-corpus 2,907, pdf20examples 7): the only new
    rows are CT-STRUCT-7 (pass 594, fail 2, not_applicable 2,338, needs_external_fact 2); no
    other row changes. The failures are `synthetic-struct-claim-bad` and veraPDF-corpus
    `PDF_UA-1/7.20 XObjects/7.20-t02-fail-a` (three `Figure` elements hold MCID 0 of one form
    XObject through `/Stm`; the parent tree names one). No specimen named "pass" fails. 2,104
    content items were compared and 25 could not be (20 on pages without `/StructParents`).
  - S1000D Issue 4.2: CT-STRUCT-7 fails with 3,028 (626 on page 824 and 2,402 on page 1784);
    the 2 on page 1199 are not compared, the page having no `/StructParents`. The
    logical-structure domain takes about 30 ms longer (1.13 s against 1.10 s).
  - Not seen in any specimen, so not confirmed on real files: a parent tree array shorter than
    the MCID, an array element that is null or a direct value, a `/Pg` that is not a page.
- **A pass can mean that nothing was compared.** When the `/StructParents` keys are not in the
  parent tree, every content item is "not compared" and CT-STRUCT-7 passes; CT-STRUCT-1 is the
  constraint that fails for such a file.

### Changed

- **The clause ids of CT-STRUCT-5 and CT-STRUCT-6 are now confirmed against the specification**
  (pdf-spec-mcp 0.15.0, ISO 32000-2; 0.10.0 said they had not been read again). No constraint,
  fact or verdict changes; only the notes in `tables/logical-structure.json` do.
  - R-14.7.2-23 is the `Pg` row of Table 355 (shall): required when `/K` is an integer or an
    array that holds integers.
  - R-14.7.5.2-19 is one sentence in the `Pg` row of Table 357 (shall). It says both that the
    `/Pg` of a marked-content reference overrides the `/Pg` of its structure element and that it
    is required when the structure element has none. No sentence changes this when `/Stm` is
    present.
  - §14.7.2, §14.7.5.2 and §14.7.5.4 hold no sentence that passes `/Pg` from an ancestor element
    to a child element.
- **Measured on the corpus (2,935 specimens: fixtures 21, veraPDF-corpus 2,907, pdf20examples 7),
  0.9.0 against 0.10.0:** the only new rows are CT-STRUCT-5 and CT-STRUCT-6 (pass 594,
  not_applicable 2,338, needs_external_fact 2, fail 1 each); the one failure is
  `synthetic-struct-pg-bad`. No other row changes.
- **What CT-STRUCT-5 and CT-STRUCT-6 do not detect, found on S1000D Issue 4.2:** several
  structure elements that hold the same MCID of the same page in `/K`. Every such element has
  its own `/Pg`, so both constraints pass. CT-STRUCT-7 above is for this form.

## [0.10.0] - 2026-12-22

### Added

- **CT-STRUCT-5: a structure element whose `/K` holds a marked-content identifier has `/Pg`**
  (ISO 32000-2 §14.7.2 Table 355, R-14.7.2-23; pdf-verify-mcp#85).
- **CT-STRUCT-6: a marked-content reference has `/Pg` itself, or its structure element does**
  (§14.7.5.2 Table 357, R-14.7.5.2-19).
  - Both are counted in one downward walk of the structure tree from the root's `/K`. A `/K` item
    is read as Table 355 gives it: an integer is an MCID, a dictionary with `/Type /MCR` or
    `/Type /OBJR` is a reference, any other dictionary is a structure element.
  - **The `/Pg` of an ancestor element is not applied.** Tables 355 and 357 say that the `/Pg` of
    a reference overrides the `/Pg` of the element that holds it; no clause read so far passes
    `/Pg` from an ancestor element down to a child element (normativepdf ADR-0011).
  - New facts `struct.elements.withMcidButNoPg` and `struct.mcrs.withoutPg` (counts), and
    `struct.elements.walked` and `struct.elements.unreadable` (observations, not judged).
  - The walk lives in `src/facts/logical-structure.ts`: normativepdf 0.14.0 has no shared reader
    for the structure tree yet (stage 2 of ADR-0011).
- **What it now detects:** an element that names content by MCID without saying on which page,
  including the case where only an ancestor has `/Pg`; a marked-content reference for which
  neither it nor its element names a page.
- **What it still does not detect:** whether the element the parent tree gives for an MCID is the
  element whose `/K` holds that MCID (pdf-verify-mcp#85 stops at the `/Pg` requirement); whether
  `/Pg` points at a page object, or the MCID exists in that page's content stream; `/Pg` of an
  object reference (Table 358). Elements beyond a reference that could not be read are not
  checked.
- **Not confirmed in this change:** the text of Tables 355 and 357 was not read again (the
  specification was not available where the change was written). The clause ids are the ones
  normativepdf ADR-0011 and `src/struct/struct-tree.ts` cite. Whether "shall be present if the
  structure element has no `/Pg`" in Table 357 has an id of its own, other than R-14.7.5.2-19,
  is to be checked with pdf-spec-mcp before release.

### Acceptance

- Two synthetic specimens, `synthetic-struct-pg-good` and `synthetic-struct-pg-bad`
  (`scripts/gen-structure-specimens.mjs`). The bad one fails CT-STRUCT-5 with 2 elements (one of
  them under a `Sect` that has `/Pg`) and CT-STRUCT-6 with 1 reference.
- Golden A/B over the 19 specimens in `fixtures/` before the change: 38 new rows (2 per file), no
  other row changes. The corpus (2,932 specimens) was not run for this change.

## [0.9.0] - 2026-12-21

### Changed

- **normativepdf 0.12.0 → 0.14.0 and @normativepdf/recover 0.2.1 → 0.2.2.** recover 0.2.2 carries
  the same normativepdf 0.14.0; with recover left at 0.2.1, two copies are installed and the
  types of `PdfDocument` do not match. The golden over 2,932 specimens shows 0 differences from
  the swap alone.

### Added

- **CT-ANNOT-17: a check box or radio button widget's `/AS` matches the field's `/V`**
  (ISO 32000-2 §12.7.5.2.3 R-12.7.5.2.3-5, §12.7.5.2.4 R-12.7.5.2.4-3; pdf-verify-mcp#48).
  - It applies to widgets whose `/FT` is `Btn` with the Pushbutton flag (Table 229 bit 17)
    clear. `/FT`, `/Ff` and `/V` are read up `/Parent` with normativepdf's
    `inheritedFieldAttribute` (Table 226), so a `/V` held only by the parent field counts.
  - It is not "`/AS` equals `/V`": in the example of §12.7.5.2.4 the radio button that is not
    selected has `/AS /Off` while the parent's `/V` names the other one. So `/AS` is expected to
    be `/V` when the widget's `/N` has a state of that name, and `Off` otherwise. A field without
    `/V` takes the default `Off` (§12.7.5.2.4).
  - New facts `annot.button.isStateful` and `annot.button.asMatchesValue`. They are `null` when
    the walk up `/Parent` stopped (unreadable, cycle, depth); `asMatchesValue` is also `null` when
    `/AS` is absent (CT-ANNOT-4's case), `/N` is not a subdictionary or `/V` is not a name.
- **What it now detects:** a field whose value says one thing while the widget shows another
  (for example `/V /Yes` with `/AS /Off`). veraPDF does not report this (pdf-verify-mcp#48,
  2026-12-13: no rule fired on such a file under 1b, 2b, 4, ua1 or ua2).
- **What it still does not detect:** an `/AS` naming a state that `/N` does not have (an absent
  `Off` appearance is allowed, R-12.7.5.2.3-3, and no clause forbids the rest); `RadiosInUnison`
  and `NoToggleToOff` (R-12.7.5.2.3-11, R-12.7.5.2.4-2), which need every widget of a field.

### Acceptance

- Golden A/B for CT-ANNOT-17 (2,932 specimens, both sides on normativepdf 0.14.0): 473 new rows
  (6 pass, 461 not_applicable, 2 needs_external_fact, 4 fail); no other row changes.
- The 3 failures outside the synthetic specimens are radio button fields with no `/V` (default
  `Off`) whose first widget has its on state in `/AS`: veraPDF-corpus
  `PDF_UA-1/7.18 Annotations/7.18.1 General/7.18.1-t03-fail-d`, `7.18.1-t03-pass-e` and
  `PDF_A-4/6.4 Interactive forms/6.4.1 General/veraPDF test suite 6-4-1-t01-pass-b`. Their pass or
  fail names other rules; under R-12.7.5.2.4-3 the parent's `V` (Off) is not that widget's `AS`.
- `synthetic-annot-good` gains a radio button field (two widgets, `/V` on the parent only) and a
  check box; `synthetic-annot-bad` gains a check box whose parent has `/V /Yes` and whose widget
  has `/AS /Off`.

## [0.8.0] - 2026-12-21

### Added

- **CT-ANNOT-16: an appearance dictionary has a normal appearance `/N`** (ISO 32000-2 §12.5.5,
  Table 170 `N`, *Required*). It applies to every annotation whose `/AP` is a dictionary and
  checks that `/AP /N` resolves to an appearance stream or an appearance subdictionary. New fact
  `annot.ap.hasN`; it is `null` when `/AP` is absent or the `/N` reference cannot be read, so an
  unreadable object is not reported as a missing one.
- **What it now detects:** an `/AP` that carries only `/R` and/or `/D`, or is empty. CT-ANNOT-3
  only checks that `/AP` exists, so such annotations passed it. Table 170 also makes `/N` the
  default for `/R` and `/D`, so without `/N` no appearance is defined at all.
- **What it still does not detect:** whether the state named by `/AS` exists inside an `/N`
  subdictionary (left to pdf-verify-mcp#48), and whether the appearance stream draws anything.
- **New domain `logical-structure`** (ISO 32000-2 §14.7.5.4, the structural parent tree;
  pdf-verify-mcp#44) with a new scope of the same name: one subject per document. It is bundled,
  so a check without `domains` now applies it too.
  - **CT-STRUCT-1** (R-14.7.5.4-3, -14): every `StructParents` / `StructParent` key reached from a
    page has an entry in the parent tree. Pages, annotations and XObjects are counted separately,
    so "almost every key is gone" (a rewrite lost the tree) and "one key is missing" read
    differently in `actual`.
  - **CT-STRUCT-2** (R-14.7.5.4-9): `ParentTreeNextKey`, when present, is an integer greater
    than every key in use. Absent is not_applicable (Table 354 makes it optional).
  - **CT-STRUCT-3** (R-14.7.5.4-20, Table 359): no object has both `StructParent` and
    `StructParents`.
  - **CT-STRUCT-4** (R-14.7.5.4-6, -7): no key is held both by a content stream (`StructParents`,
    whose value must be an array) and by an object (`StructParent`, whose value must be a
    reference); one value cannot be both.
- **What it still does not detect:** keys shared by two content streams or by two objects
  (§14.7.5.4 does not say keys are unique; the count is kept as the fact
  `struct.keys.heldByMoreThanOneObject`, which the report does not show unless a constraint
  fails); objects no page reaches, and annotation appearance streams (not walked); whether a
  page with `StructParents` actually contains marked content; whether the elements the parent
  tree points to match a downward walk of the structure tree (pdf-verify-mcp#85).

### Acceptance

- Golden A/B (`scripts/golden.mjs`, sets `fixtures`, veraPDF-corpus, pdf20examples; 2,930
  specimens): the only differences are 465 new CT-ANNOT-16 rows (251 pass, 209 not_applicable,
  2 needs_external_fact, 3 fail) and the 3 violation counts they raise. No pass → fail, no
  readable → unreadable, no missing row.
- The 3 failures: the new deliberate violation in `synthetic-annot-bad` (`/AP` with `/R` only),
  and veraPDF-corpus `isartor-6-5-3-t04-fail-b` (`/AP` with `/R` and `/D`) and `-fail-c`
  (`/AP` without `/N`). Both Isartor files are PDF/A-1 negative tests for §6.5.3 and lack `/N`.
- `synthetic-annot-bad` gains one annotation; `synthetic-annot-good` is regenerated byte for byte.
- Golden A/B for `logical-structure` (sets `fixtures`, veraPDF-corpus, pdf20examples; 2,932 specimens): every specimen
  gains one subject and four CT-STRUCT rows; no other row changes, no pass → fail, no readable →
  unreadable. Specimens with a structure tree root: 594 (the two synthetic ones included).
- Failures outside the synthetic specimens: CT-STRUCT-1 in 3 veraPDF-corpus files, all negative
  tests — `PDF_UA-1/7.20 XObjects/7.20-t02-fail-a` (2 pages) and `ISO 32000-1/veraPDF test suite
  6-8-3-3-t01-fail-a` / `-fail-b` (1 page each). The 4 pages agree with the count taken for
  pdf-verify-mcp#44 on 2026-12-13. CT-STRUCT-2, -3 and -4 fail only on `synthetic-struct-bad`.
- The S1000D Issue 4.2 specimen from pdf-verify-mcp#44 was not at hand and was not measured.

## [0.7.4] - proposed

Proposed version: 0.7.4 (the maintainer decides; `package.json` still says 0.7.3).
Dependency update only: **normativepdf 0.10.0 → 0.12.0** and **@normativepdf/recover 0.2.0 → 0.2.1**.
The library API, the CLI, the exit codes and the tables are unchanged.

### Changed

- **normativepdf 0.12.0.** Between 0.10.0 and 0.12.0 normativepdf changed the document editor
  (0.10.1), the serializer (0.10.2) and added number trees, name trees and the structural parent
  tree under `struct/` (0.11.0, 0.12.0). This package calls none of them yet; the update makes
  `readNumberTree` / `readParentTree` available for the parent-tree constraints planned in
  pdf-verify-mcp#44.
- **@normativepdf/recover 0.2.1**, which carries the same normativepdf 0.12.0. Its API and
  behaviour are unchanged. Both are pinned exactly, so with recover left at 0.2.0 a consumer
  would have installed normativepdf 0.10.0 under recover next to 0.12.0. `npm ls normativepdf`
  shows a single, deduped 0.12.0.

### Acceptance

- Golden A/B (`scripts/golden.mjs`, three sets: `fixtures`, veraPDF-corpus, pdf20examples;
  2,930 specimens, only the two dependencies swapped): **0 differences** — no pass → fail, no
  readable → unreadable, no missing row, no attributable difference. The fourth set used for
  0.7.3 (`_wout`, 4 files of writer output) was not at hand and was not measured.
- The CI list (`check:engines`, `check`, `typecheck`, `typecheck:tests`, `validate:tables`,
  `build`, `test`) passes on Node 22.23.5; 46 tests pass. Node 20 was not run locally (CI runs it).

## [0.7.3] - 2026-12-05

Dependency update only: **normativepdf 0.9.1 → 0.10.0** and **@normativepdf/recover 0.1.3 → 0.2.0**.
The library API, the CLI, the exit codes and the tables are unchanged.

### Changed

- **normativepdf 0.10.0.** It adds a byte source (`ByteSource`: `length` and a synchronous
  `read(start, end)`) that `parsePdf`, `PdfDocument` and the xref readers accept in place of a
  `Uint8Array`. This package still passes a `Uint8Array`, so what it reads is unchanged.
- **@normativepdf/recover 0.2.0**, which carries the same normativepdf 0.10.0. `openDocument`
  now tries the trailing `startxref` first and gathers every section only when the chain stops.
  Both are pinned exactly, so with recover left at 0.1.3 a consumer would have installed
  normativepdf 0.9.1 under recover next to 0.10.0. `npm ls normativepdf` now shows a single,
  deduped 0.10.0.

### Acceptance

- Golden A/B (`scripts/golden.mjs`, the four fixed sets, 2,934 specimens, same `dist/`, only the
  two dependencies swapped): **0 differences** — no pass → fail, no readable → unreadable, no
  missing row, no attributable difference.
- The CI list (`check:engines`, `check`, `typecheck`, `typecheck:tests`, `validate:tables`,
  `build`, `test`) passes on Node 22 and Node 20; 46 tests pass.

## [0.7.2] - 2026-11-03

Dependency update only: **normativepdf 0.9.0 → 0.9.1** and **@normativepdf/recover 0.1.2 → 0.1.3**.
The library API, the CLI, the exit codes and the tables are unchanged.

### Changed

- **normativepdf 0.9.1.** Its one change is how a text string (§7.9.2.2) is decoded: a UTF-16
  surrogate that is not part of a pair now becomes U+FFFD instead of being passed through as
  a lone surrogate. (A trailing odd byte and malformed UTF-8 were already U+FFFD in 0.9.0.)
- **@normativepdf/recover 0.1.3**, which carries the same normativepdf 0.9.1. Both are pinned
  exactly, so with recover left at 0.1.2 a consumer would have installed normativepdf 0.9.0
  under recover next to 0.9.1 — two copies reading the same file. `npm ls normativepdf` now
  shows a single, deduped 0.9.1.

### Acceptance

- Golden A/B (`scripts/golden.mjs`, the four fixed sets, 2,934 specimens, same `dist/`, only the
  two dependencies swapped): **0 differences** — no pass → fail, no readable → unreadable, no
  missing row, no attributable difference.
- The golden freezes verdicts and the observation, not every decoded string, so the change was
  also probed directly: of the 31,429 strings in the corpus, 367 start with the UTF-16BE BOM and
  16 with the UTF-8 BOM, and **none contains an unpaired surrogate**. The 0 above therefore means
  the corpus does not exercise the change, not that the change went unseen.

## [0.7.1] - 2026-11-03

The first published version with the 0.7.0 changes. **0.7.0 was tagged but never
published to npm**: the publish workflow ran the tests before the build, and
`SPEC-CONSTRAINTS-CHECK-006` — which runs the built CLI (`dist/cli.js`) on a specimen —
failed because `dist/` did not exist yet. Nothing broken was released; the test named the
missing file and stopped the run. The library, the CLI and the tables are the same as
0.7.0 below.

### Fixed

- **The publish workflow builds before it tests**, in the same order as `ci.yml`. The design
  of the 0.7.0 change said "CI runs `npm run build` before `npm test`" after reading
  `ci.yml` only; `publish.yml` had the opposite order.

## [0.7.0] - 2026-11-03 (not published)

### Fixed

- **The CLI no longer exits 0 when it decided nothing** (`SPEC-CONSTRAINTS-CHECK-005`/`006`,
  OpenSpec change `cli-undecided-exit-code`). The exit codes promise 2 for "could not decide",
  but for an encrypted file whose key cannot be derived every constraint is
  `needs_external_fact` (0.6.0), violations are 0, and the CLI returned
  `violations > 0 ? 1 : 0` — so `pdf-constraints check locked.pdf` exited 0, "no violations
  found", without having evaluated a single constraint. The summary line said
  `Not decided: N`, but a CI job reading only the exit code saw a pass. Nothing tested the CLI.
  It now exits 2 when no result is `pass` / `fail` / `not_applicable` and at least one is
  `needs_external_fact`. A report with some decided results keeps 0 / 1 by its violations;
  an empty report keeps 0. The library API and the report are unchanged.

## [0.6.1] - 2026-08-30

Reads through [`@normativepdf/recover`](https://www.npmjs.com/package/@normativepdf/recover)
**0.1.2** instead of 0.1.1. One specimen stops being guessed at.

### Changed

- **依存: `@normativepdf/recover` 0.1.1 -> 0.1.2。** 0.1.2 は、`startxref` がどれも
  読めない文書で**相互参照節そのものをファイルの中から探す**ようになった版である
  （§7.5.8.1 —— 相互参照ストリームは `N G obj` で書かれた普通の間接オブジェクトなので
  走査で見つかる）。

  🔴 **この上げ方は任意ではない。** 0.6.0 は `@normativepdf/recover` を `0.1.1` に
  **完全一致で固定**していた。消費側（pdf-verify-mcp）が 0.1.2 に上げても、npm は
  この package の下に 0.1.1 を入れ子で置くので、`checkFile` は古い読み口を通り続ける。
  実測: 入れ子に 0.1.1 を置くと `ua-broken-startxref.pdf` は `ParseError` のまま、
  外して 0.1.2 を読ませると 11 オブジェクト・ページツリー到達になる。

### Fixed（計器）

- **`scripts/golden.mjs` が `observation` を凍結する。**

  🔴 判定だけを凍結していたので、**読めた範囲が動いても差 0 件になっていた。**
  この依存の上げを最初に測ったとき、A/B は差 0 件を出した。実際には veraPDF の
  `6-1-2-t01-fail-a.pdf` が「組み直した 17 件」から「ファイルの表の 18 件」へ
  変わっている。`observation` は `CheckReport` の公開項目で、0.5.0 で `scope` を
  足したところでもある —— そこが動いたことを言えない計器は、その版の主張を支えられない。

  凍結するのは `xrefChain` `objects` `pagesReached` `pages` と `scope` の
  `recovered` / `reconstructed` / `newestSectionUnreadable` / `sections` /
  `chainStop` / `continuedPastStop` / `filledFromScan` / `encrypted` /
  `authenticated`、それに `refusal` の有無。`refusal` の**文面は取らない** ——
  normativepdf のメッセージそのままで、版が上がれば言い回しが変わる。

  T-3 に 3 件足した（8 -> 11）。**判定を 1 つも動かさずに読めた範囲だけを動かす**
  変異で、0.6.0 の計器は 3 件とも差 0 件を返していた。

  この項目を持たないゴールデン（0.6.0 以前）と突き合わせても差にはしない。

### 受入（A/B・検体 2,934 件）

`@normativepdf/recover` だけを 0.1.1 と 0.1.2 で入れ替え、同じ dist で採った。

```
before-rec012.json <-> after-rec012.json
  🔴 pass -> fail / 読めた -> 読めない / 行が消えた : 0 件
  帰属を書く差                                     : 5 件（1 検体）

veraPDF-corpus/PDF_A-1b/6.1 File structure/6.1.2 File header/
  veraPDF test suite 6-1-2-t01-fail-a.pdf
    observation.xrefChain      "unreadable" -> "complete"
    observation.objects        17           -> 18
    observation.reconstructed  true         -> false
    observation.sections       0            -> 1
    observation.chainStop      "unreadable" -> "complete"
```

**判定（`rows`）は 1 行も動いていない。** 動いたのは射程の申告だけで、向きは
「組み直した（推測）」から「ファイルが持っている表を読んだ」である。

計器の T-3 は 11 件とも差を報告した。単体 41 件・`validate:tables` 3 表・
`check:engines`・`typecheck` / `typecheck:tests` / `biome` / `build` は緑。

## [0.6.0] - 2026-08-29

An encrypted document whose key cannot be derived was reported as `pass`. It is now
`needs_external_fact`.

### Fixed

- **`checkBytes` / `checkFile` no longer return `pass` for a document they could not read.**
  When `/Encrypt` is present and the empty password does not produce the file key,
  `openDocument` returns a document but hands out no objects — it does not serve ciphertext
  with the face of plaintext (ADR-0008). Every fact then comes back `null`, every assert
  guarded by `onlyWhen: exists` is skipped, and the result was **zero violations, therefore
  `pass`**. Two specimens (`ua-enc-aesv3-pw.pdf`, `ua-enc-aesv2-pw.pdf`) reported
  `CT-META-3: pass` on documents where not one object had been read.

  A password is a fact that cannot be determined from the file alone. That is what
  `needs_external_fact` is for. When `scope.encrypted` is true and `scope.authenticated` is
  false, every constraint in the loaded tables now yields:

  ```
  status:  needs_external_fact
  missing: given.password
  target:  (document)
  ```

  A document that *is* encrypted but whose key the empty password does derive
  (`ua-enc-aesv3.pdf`) is unaffected and is judged as before. The condition is
  "the key could not be derived", not "the file is encrypted".

### Added

- `fixtures/ua-enc-aesv3-pw.pdf`, `fixtures/ua-enc-aesv2-pw.pdf`, `fixtures/ua-enc-aesv3.pdf`
  — the axis was absent from this package's specimen set, so the first A/B over 2,934
  specimens showed **0 differences** for a change that fixes two of them. The specimens came
  from pdf-verify-mcp's `.golden/specimens`.

### 受入（A/B・検体 2,934 件）

```
before-0.6.0.json <-> after-0.6.0.json
  🔴 pass -> fail / 読めた -> 読めない / 行が消えた : 0 件
  pass -> needs_external_fact                    : 2 件（CT-META-3 × 2、直したかったもの）
  not_applicable -> needs_external_fact          : 10 件
  行が増えた                                     : 40 件
```

52 行はいずれも `-pw` の 2 検体（26 制約 × 2）から出ている。他の 2,932 件は 1 行も動いていない。

**空振り検査の対**: `ua-enc-aesv3.pdf`（暗号化されており、かつ空パスワードで鍵が導ける）は
`pass:3 / not_applicable:3` のまま変わらない。分岐から `!scope.authenticated` を外すと
この検体のテストだけが落ち、分岐ごと外すと `-pw` の 2 件のテストだけが落ちる。

単体 41 件・`validate:tables` 3 表・`check:engines` は緑。

## [0.5.0] - 2026-08-29

PDFs are now opened through
[`@normativepdf/recover`](https://www.npmjs.com/package/@normativepdf/recover) instead of
calling `parsePdf` directly. The core refuses a file that violates the clauses — correct for a
library, but it left this package with **nothing to say** about those files. **15 of 2,931
specimens produced a `ParseError` and had not a single constraint applied to them.** They are
now checked.

### Added

- `observation.scope` — how far the document could be read
  (`recovered` / `chainStop` / `reconstructed` / `sections` / `objects` / … ).
  🔴 **This is not a verdict.** When `reconstructed` is true the cross-reference table was
  rebuilt rather than read from the file, and a reader of the results has to be told so:
  "no failures" and "that part was never observed" are different statements.
  The COS `/Encrypt` dictionary is not included (it would leak the internal representation).

### Removed

- `src/facts/cos.ts` (141 lines, internal). The COS reading helpers now come from
  `@normativepdf/recover`, which is the same code pdf-verify-mcp reads through.
  14 functions were duplicated by name across the two packages and **`has()` disagreed**:
  this package applied ISO 32000-2 §7.3.7 ("a dictionary entry whose value is null shall be
  treated the same as if the entry does not exist"), the other did not. The clause won;
  `@normativepdf/recover` 0.1.1 carries the fix (ADR-0010, acceptance face 2).

### 受入（A/B・検体 2,931 件）

```
base-0.4.0.json <-> after-recover.json
  🔴 pass -> fail / 読めた -> 読めない / 行が消えた : 0 件
  読めなかった -> 読めた                          : 15 件（受入 3 の予測どおり）
  行が増えた                                     : 105 件（読めるようになった検体から出た行）
  not_applicable -> pass                        : 5 件（同じ 15 件の中）
  subjects 1 -> 10                              : 1 件
```

最後の 1 件は `_wout/dss-pades-5sigs-doctimestamp-w2.pdf` —— `/Prev 0` でチェーンが
切れている文書で、条文どおりに読むと目録の向こうが見えない。回復方針で読み進めた結果、
フォントの subject が 9 件増えた。**判定が緩んだ差は 1 件も無い。**

単体 38 件・`validate:tables` 3 表・`check:engines` は緑。

## [0.4.0] - 2026-08-28

`pdf-lib` is gone from the dependencies; PDFs are read through
[`normativepdf`](https://www.npmjs.com/package/normativepdf) 0.9.0, which reads the clauses
directly. **Some files are judged differently as a result.** The change was measured over 2,931
specimens (`fixtures` + the veraPDF corpus + the PDF 2.0 examples + round-trip output) against a
frozen report taken while pdf-lib was still in place, and every difference is accounted for:
**no `pass → fail`, and no `fail → not_applicable`** — that is, no constraint stopped being able
to disprove anything.

### Removed

- **`collectSubjects`, `extractors` and `FactExtractor` are no longer exported** (breaking).
  Fact extraction is internal now. The extractors are meant to be replaceable, and a consumer
  holding their type makes the public surface move every time the reader underneath changes.
  The entry points are `checkBytes` and `checkFile`. If an external extension point is ever
  needed, it will come back in a form that does not name a parser's types.
- `pdf-lib` is no longer a dependency (and is not in `devDependencies` either).

### Added

- **`CheckReport.observation` — how much of the file was read. It is not a verdict.**
  `xrefChain` (where the walk up the `/Prev` chain stopped, §7.5.6), `objects`, `pagesReached`
  and `pages`. "A document with no annotations" and "a document whose annotations could not be
  read" look the same in `results`; that the observation did not cover the whole file can only
  be said here. The CLI prints one line about it when `xrefChain` is not `complete`.
- **`descriptor.fontFileKey` can now be `unreadable`** — the font program is referenced, but the
  object could not be taken (a clause violation) or could not be decoded. Every constraint that
  looks at embedding gates on this fact, so they fall to `not_applicable`: **what could not be
  observed is not reported as a violation.** A reference whose target does not exist is *not*
  `unreadable` — an undefined indirect reference is equal to null (R-7.3.10-13), which is
  something observed about the file, so the constraints still judge it.

### Changed

- **Text strings with a UTF-8 byte order mark are read** (R-7.9.2.2.1-4, PDF 2.0). pdf-lib 1.x
  does not implement this: a `/CreationDate` beginning `EF BB BF` was decoded as PDFDocEncoding
  and became `ï»¿D:...`, so `CT-META-3` **reported two violations against a conforming file**.
  Language escape sequences in UTF-16BE strings (§7.9.2.2.2) are now removed as well.
- **Date syntax follows `normativepdf`'s `parsePdfDate` (§7.9.4).** The exported
  `parsePdfDate(value): number | null` keeps its shape.
- **A name object's `#xx` escapes are resolved in `target`** (R-7.3.5-13): a report that read
  `TMJTIB+FreeMonoBold#c4` now reads `TMJTIB+FreeMonoBoldÄ`.
- **A dictionary entry whose value is null counts as absent** (R-7.3.7-7).
- **Encrypted documents can be read.** `parsePdf` decrypts as the objects are materialised (§7.6).
- **The trailer `/Info` of a hybrid-reference file (`XRefStm`) is read.** pdf-lib carried the key
  with an undefined value, so the Info dates were never observed.
- 🔴 **A file whose structure violates the clauses is no longer read at all.** The
  cross-reference table (§7.5.4), the file header (§7.5.2) and the catalog `/Version`
  (§7.7.2 Table 29) are read strictly, and recovery is left to the consumer. Fourteen corpus
  specimens are affected, all of them deliberately broken *fail* files. `checkBytes` and
  `checkFile` throw for those.
- 🔴 **When the revision chain is truncated, only what was read is judged.** On a `/Prev 0`
  specimen the subject count went from 10 to 1. `observation` is what says so.

### Requires

- Node.js 20 or later (unchanged)
- `normativepdf` 0.9.0

## [0.3.0] - 2026-07-28

### Added

- **A failing assertion now carries its `note` into the result.** The tables have been able to
  attach a note to an assertion since 0.1.0, but the evaluator dropped it, so it reached nobody.
  `Failure.note` is optional and additive; consumers that ignore it are unaffected. The CLI
  prints it as a `Context:` line.

  This surfaced with CT-ANNOT-9. The clause requires counterclockwise `QuadPoints`
  (R-12.5.6.10-5) and essentially every real-world writer uses Z order instead, deliberately,
  because following the clause literally breaks rendering in major viewers. Without the note the
  report said only "the vertex order is not counterclockwise" — true, and read as a defect. A
  constraint whose failure needs context is not served by a message field alone: **the context
  has to travel with the failure, or it does not exist.**

## [0.2.0] - 2026-07-28

### Added

- **A third table: `annotation` (CT-ANNOT-1〜15), mapped from ISO 32000-2 §12.5.** It covers the
  appearance dictionary a writer owes (`AP`), paragraph breaks in `Contents`, the syntax of `C`,
  `BM` and `F`, `QuadPoints` winding, the `Popup` / `IRT` relationships, and the rule that an
  annotation dictionary belongs to exactly one page.

  **`AP` is the reason this domain was chosen.** ISO 32000-1 made the appearance dictionary
  optional and 32000-2 made it a `shall` for writers, so a validator built on 32000-1 — which is
  what PDF/UA-1 validation is — never asks about it. Measured on specimens produced by the two
  writer versions that bracket the fix: `@shuji-bonji/pdf-writer-mcp@0.9.1` fails CT-ANNOT-3 on
  all three annotations it can write and CT-ANNOT-5 on the one carrying a line break, while
  v0.16.0 fails neither.

- **A new scope, `annotation`** (one annotation = one subject), with its fact extractor. The
  registry was written expecting this; `page` was deliberately **not** added — per-page facts
  (`/NM` duplication, `/IRT` on the same page, references from more than one page) are computed
  during extraction and carried on the annotation subject instead.

- **Specimens.** `bad-annot-0.9.1` / `good-annot-0.16.0` carry the known regression pair;
  `synthetic-annot-good` / `synthetic-annot-bad` (built by `scripts/gen-annotation-specimens.mjs`)
  exercise every constraint from both sides. The good specimen is checked to reach `pass` — not
  merely `not_applicable` — on all fifteen, because a rule that is only ever skipped has not
  been tested.

### Notes

- **No new predicate operators.** The frozen set of eight still covers a third domain; what grew
  instead is the fact vocabulary. The trade is deliberate and it has a cost: judgements such as
  "is this quadrilateral counterclockwise" now live in the extractor rather than in the table, so
  `factVocabulary` states the deciding rule for each of them.

- **CT-ANNOT-9 fails on output from pdf-writer-mcp, and that is the intended result.** The clause
  requires counterclockwise vertices (R-12.5.6.10-5); the industry writes them in Z order, which
  is not merely clockwise but **not a simple polygon at all** — opposite edges cross and the
  signed area is zero, so the fact reports `nonSimple`. Writing the table to let that pass would
  have made it a ruler shaped to fit one implementation. The failure carries a note explaining
  that following the clause literally breaks rendering in major viewers, and leaves the decision
  to the reader.

- **Table rows marked "(Required)" carry no requirement id in the corpus**, since they are not
  `shall` sentences. Rather than invent ids, those constraints cite the row as
  `Table 166:Subtype`; `source.table` / `source.key` carry the same information for re-collation
  when the pdf-spec corpus is updated.

- **R-12.5.2-9 (`/M` date format) is not mapped.** The clause says the format *should* be a date
  string, and the `shall` binds processors to accept any format. Mapping it would have
  manufactured a requirement out of a recommendation.

## [0.1.1] - 2026-07-26

### Fixed

- **`README.ja.md` was missing from the published package.** `files` did not list it, and npm
  only auto-includes `README.md` — so the `[日本語](./README.ja.md)` link on the npm page led
  nowhere. It is now packaged alongside the English README.

### Documentation

- **The README is now English, with the Japanese kept as `README.ja.md`.** The npm page and the
  GitHub landing page are what a reader sees before anything else, and they were addressing only
  part of the audience. Nothing about the package's behaviour changed.

## [0.1.0] - 2026-07-26

### Added

- **First release — constraint tables and a deterministic evaluator.** Extracted from the
  proof of concept in [pdf-spec-mcp#12](https://github.com/shuji-bonji/pdf-spec-mcp/issues/12)
  after the mapping was shown to work across two domains: the first re-detected known
  defects (writer W-2/W-3/W-4), the second found an unknown one
  (writer W-6, `ensure_pdfa` writing a non-equivalent `xmp:CreateDate`).

- **Two tables.** `font-embedding` (CT-FONT-1〜5; ISO 32000-2 §9.9.1, §9.9.2, §9.7.4.2 and
  Tables 124/125) and `document-metadata` (CT-META-1〜6; §14.3.2, §14.3.3, §14.3.4, §7.9.4).
  Each records where it was mapped from (`sourceSpec`), so it can be re-checked when the
  specification corpus moves.

- **Four states, no verdict.** Constraints resolve to `pass` / `fail` / `not_applicable` /
  `needs_external_fact`. The last exists because some clauses depend on facts that are not in
  the file — whether a font is a *subset* is known only to whoever made it. Those are supplied
  through `given.*`; without them the constraint degrades rather than defaulting into a silent
  pass or a false accusation.

- **"Violation" vs "trace of a violation".** Where a clause addresses the PDF *processor*
  (the act of writing), a file can only show that someone broke it — not that the last writer
  did (§14.3.4 explicitly allows leaving an existing inconsistency alone). Such constraints
  carry `subjectNote` and their failures are reported as traces.

- **CLI with three exit codes** — 0 no violations found, 1 violations found, **2 could not
  decide**. Keeping "could not decide" out of 0 and 1 is deliberate: reading exit 0 as success
  is how a tool that silently did nothing got mistaken for one that worked.

- **The tables are validated too** (`npm run validate:tables`, wired into CI). A constraint
  table is a mapping of normative text, not inert data; treating it as data is how a synthesised
  table with fabricated rows once became the baseline for its own acceptance test. The validator
  is dependency-free, reads `tables/schema.json` as the single source for enums and patterns, and
  additionally checks what JSON Schema cannot express — that every fact a predicate references
  is declared in the vocabulary, and that constraints with a `subjectNote` do not word their
  failures as outright violations.

### Notes

This package is a library, not an MCP server. It will be exposed through pdf-verify-mcp's
`validate_clauses`. It does not quote the specification (that is pdf-spec-mcp) and it does not
issue verdicts (that is `evaluate_policy`). The absence of failures is never proof of conformance.
