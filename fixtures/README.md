# 検体（fixtures）

**期待値は「構築時に分かっている正解」から来ている。** どの writer の版で作ったかが答えを決めており、
検体を作り直すときも同じ手順で再現できる（ここが曖昧だとテストが何を測っているか分からなくなる）。

出自: `mcps/_constraint-table-poc/`（pdf-spec-mcp#12 の PoC）。

## font-embedding — writer B-14（W-2/W-3/W-4）の是正前後

| ファイル | 作り方 | 期待 |
|---|---|---|
| `bad-0.13.1.pdf` | `@shuji-bonji/pdf-writer-mcp@0.13.1` の `create_text_pdf`（`.otf` = Noto Sans JP） | CT-FONT-1/2/3/4 fail（violations 8） |
| `good-0.15.1.pdf` | 同 v0.15.1 で同じ入力 | 違反なし |
| `bad-ttf-0.13.1.pdf` | v0.13.1 で `.ttf`（DejaVuSans） | CT-FONT-3/4 のみ fail（violations 4） |
| `good-ttf-0.15.1.pdf` | v0.15.1 で `.ttf` | 違反なし |

`.otf` と `.ttf` で期待が違うのが要点。**本物の TrueType では W-2 は起こらない**ので、
`bad-ttf` は CT-FONT-1 が pass・CT-FONT-2 が not_applicable になる。この分岐が壊れていれば、
テーブルが「壊れた PDF なら何でも fail」になっているということ。

## document-metadata — Info と XMP の等価（§14.3）

| ファイル | 作り方 | 期待 |
|---|---|---|
| `base-xmp.pdf` | v0.15.1 `create_text_pdf` → 同版 `ensure_pdfa` | CT-META-4 fail（**W-6 の実挙動**） |
| `w6-fixed-base-xmp.pdf` | 同じ入力に **W-6 是正後**（v0.15.2）の `ensure_pdfa` | 違反なし |
| `bad-meta-0.9.1.pdf` | `base-xmp` に v0.9.1 の `set_metadata`（dc:title が停滞する版） | `good-meta` と同数（title は §14.3.4 の射程外） |
| `good-meta-0.15.1.pdf` | `base-xmp` に v0.15.1 の `set_metadata` | 同上 |
| `synthetic-good.pdf` | `base-xmp` の `xmp:CreateDate` を Info と同時点にバイト等長置換 | 全 pass の対照 |
| `synthetic-bad.pdf` | `synthetic-good` に pdf-lib で 3 つの故意違反（`/Subtype` 削除・`/ModDate` を `2026/07/25 22:15:36` に・`/Trapped` を boolean） | CT-META-1/3/6 fail |

`bad-meta` と `good-meta` が**同数**であることを確かめているのは、
「観測できる差異」を片端から違反にしていないことの確認である（R-14.3.4 の shall は日時のみで、
dc:title の同期は条文の義務ではない）。

## annotation — writer の AP 義務 / CR 正規化の是正前後（§12.5）

| ファイル | 作り方 | 期待 |
|---|---|---|
| `bad-annot-0.9.1.pdf` | `@shuji-bonji/pdf-writer-mcp@0.9.1` の `create_text_pdf` → `add_annotation` × 3（text は `contents` に `\n` を含める / highlight / square） | CT-ANNOT-3 が 3 件・CT-ANNOT-5 が 1 件・CT-ANNOT-9 が 1 件（violations 5） |
| `good-annot-0.16.0.pdf` | 同 v0.16.0 で同じ入力 | **CT-ANNOT-9 の 1 件のみ**（AP と CR は是正済み） |
| `synthetic-annot-good.pdf` | `scripts/gen-annotation-specimens.mjs`（pdf-lib で直接組む） | 違反なし。かつ **17 制約すべてが 1 回以上 `pass` を通る** |
| `synthetic-annot-bad.pdf` | 同スクリプト。CT-ANNOT-3 以外の 16 制約を 1 件ずつ故意に破る | 16 制約が発火（violations 19） |

**good 側で `pass` を数えているのが要点。** 制約が全部 `not_applicable` でも violations は 0 になるので、
「緑になった」だけでは規則が働いたことにならない。特に **CT-ANNOT-9 は合成検体で `pass` する**
（条文どおりの反時計回り四辺形を置いてある）ので、writer 出力での fail が
「常に落ちる規則」ではないことが確かめられる。

`bad-annot` と `good-annot` の差が **AP と CR の 2 点だけ**で、
`QuadPoints` は両版とも同じ（Z 順 = `nonSimple`）なのも意図どおり。
writer は 0.9.1 でも 0.16.0 でも同じ順序で書いており、これは意図的な逸脱である。

## 暗号化 — 鍵が導けるかどうか（§7.6）

`checkFile` が「読めなかった」と「違反が無かった」を取り違えないかを見る 3 件。
出自は pdf-verify-mcp の `.golden/specimens`。

| 検体 | `/Encrypt` | 空パスワードで鍵が導けるか | 期待 |
| --- | --- | --- | --- |
| `ua-enc-aesv3.pdf` | AESV3 | 導ける | 通常どおり判定される（`pass` / `not_applicable`） |
| `ua-enc-aesv3-pw.pdf` | AESV3 | 導けない | 全制約 `needs_external_fact` / `missing: given.password` |
| `ua-enc-aesv2-pw.pdf` | AESV2 | 導けない | 同上 |

1 件目は**空振り検査の対**である。これが無いと、`scope.encrypted` を見ているだけの分岐でも
残り 2 件のテストが通ってしまう。落とす条件は「暗号化されていること」ではなく
「鍵が導けないこと」である。

## 再生成

旧版は npm から取れる:

```sh
npm i @shuji-bonji/pdf-writer-mcp@0.13.1   # font-embedding の bad 側
npm i @shuji-bonji/pdf-writer-mcp@0.9.1    # document-metadata の bad-meta 側 / annotation の bad 側
npm i @shuji-bonji/pdf-writer-mcp@0.16.0   # annotation の good 側
```

合成検体（`synthetic-annot-*`）はスクリプトで再生成できる:

```sh
node scripts/gen-annotation-specimens.mjs
```

> ⚠️ **0.9.1 の `add_annotation` は引数の形が違う**（1 回に 1 注釈・`inputPath` / `page` / `type` /
> `rect` を直接取る）。現行の配列形式で呼ぶと検証エラーになるので、再生成時は旧版の
> スキーマに合わせること。

詳細な手順は `mcps/_constraint-table-poc/gen-specimens.md`。

## logical-structure — 親ツリーの鍵（§14.7.5.4、pdf-verify-mcp#44）と /Pg の必須（Table 355・357、pdf-verify-mcp#85）

| ファイル | 作り方 | 期待 |
|---|---|---|
| `synthetic-struct-good.pdf` | `scripts/gen-structure-specimens.mjs`（pdf-lib で直接組む。作り直すときだけ `npm install --no-save pdf-lib@1.17.1`） | 違反なし。**7 制約とも `pass`**（CT-STRUCT-5・6・7 は `/K` を持つ要素が無いので pass）。2 つの注釈が同じ `StructParent` を持つ（同じ形どうしの共有は違反にしない） |
| `synthetic-struct-bad.pdf` | 同スクリプト。4 制約を 1 件ずつ故意に破る（ページと XObject の鍵が親ツリーに無い・`ParentTreeNextKey` が使用中の鍵と同じ・注釈が両方の鍵を持つ・注釈がページと同じ鍵を持つ） | CT-STRUCT-1〜4 が発火（violations 5） |
| `synthetic-struct-pg-good.pdf` | 同スクリプト（`buildPg`）。`/K` に MCID・MCR を持つ構造要素を置き、どの形も `/Pg` が決まるようにする（要素の `/Pg`・MCR の `/Pg`・MCID を持たない要素） | 違反なし。**7 制約とも `pass`**。親ツリーは構造木と合うように組んである |
| `synthetic-struct-pg-bad.pdf` | 同スクリプト。`/K` に MCID を持つのに `/Pg` の無い要素が 2 つ（1 つは `/Pg` を持つ `Sect` の子）、自分にも持ち主にも `/Pg` の無い MCR が 1 つ | CT-STRUCT-5（actual 2）と CT-STRUCT-6（actual 1）が発火（violations 2）。祖先の `/Pg` を当てる読み方では CT-STRUCT-5 が 1 件になる |
| `synthetic-struct-claim-bad.pdf` | 同スクリプト（`buildPg('claim-bad')`）。`/Pg` は good と同じで、親ツリーとの対応だけを破る。ページ 1 の MCID 0 を 2 つの要素が `/K` に持つ（S1000D Issue 4.2 の形）、ページ 2 の MCID 1 を持つ MCR の要素と、親ツリーの指す要素が違う | CT-STRUCT-7 が発火（actual 2、violations 1）。CT-STRUCT-1〜6 は `pass` |
