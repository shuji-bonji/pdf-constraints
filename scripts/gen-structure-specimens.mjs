#!/usr/bin/env node
/**
 * logical-structure ドメインの合成検体を作る（pdf-verify-mcp#44）。
 *
 * 親ツリーと StructParents・StructParent の組み合わせを、制約 1 件ずつが発火するように組む。
 * 期待値は構築時に分かっている（どの制約を故意に破ったかを書いているのはこのファイル）。
 * 構造要素は親ツリーから参照されるだけの最小のもので、/K で内容を指していない
 * （このドメインは内容ストリームを読まない）。生成は決定論的（時刻を書かない）。
 *
 *   node scripts/gen-structure-specimens.mjs
 *
 * pdf-lib は依存に入れていない。作り直すときだけ `npm install --no-save pdf-lib@1.17.1` で入れる。
 */
import { writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { PDFDocument, PDFName } from 'pdf-lib';

const fixturesDir = join(dirname(fileURLToPath(import.meta.url)), '..', 'fixtures');

function formXObject(context, entries) {
  return context.register(
    context.stream('0 0 m 10 10 l S', {
      Type: 'XObject',
      Subtype: 'Form',
      BBox: [0, 0, 10, 10],
      Resources: context.obj({}),
      ...entries,
    }),
  );
}

async function build(kind) {
  const doc = await PDFDocument.create();
  doc.setCreationDate(new Date(0));
  doc.setModificationDate(new Date(0));
  const page1 = doc.addPage([595, 842]);
  const page2 = doc.addPage([595, 842]);
  const context = doc.context;

  const rootRef = context.nextRef();
  const element = (type) => context.register(context.obj({ Type: 'StructElem', S: type, P: rootRef }));
  const link = (structParent, extra = {}) =>
    context.register(
      context.obj({
        Type: 'Annot',
        Subtype: 'Link',
        Rect: [72, 700, 200, 720],
        StructParent: structParent,
        ...extra,
      }),
    );

  const p = element('P');
  const l1 = element('Link');
  const l2 = element('Link');
  const fig = element('Figure');
  let nums;
  let nextKey;

  if (kind === 'good') {
    // ページ 1 = 鍵 0（配列）、注釈 2 つ = 鍵 1（参照。同じ形どうしの共有は違反にしない）、
    // ページ 2 = 鍵 3（配列）、フォーム XObject = 鍵 2（参照）。NextKey は 4
    page1.node.set(PDFName.of('StructParents'), context.obj(0));
    page2.node.set(PDFName.of('StructParents'), context.obj(3));
    page1.node.set(
      PDFName.of('Annots'),
      context.obj([link(1), link(1, { Rect: [72, 600, 200, 620] })]),
    );
    const xo = formXObject(context, { StructParent: 2 });
    page2.node.set(
      PDFName.of('Resources'),
      context.obj({ XObject: context.obj({ Fm1: xo }) }),
    );
    nums = [0, context.obj([p]), 1, l1, 2, fig, 3, context.obj([p])];
    nextKey = 4;
  } else {
    // 故意の違反を 1 制約ずつ。番号は CT-STRUCT-* に対応する
    // CT-STRUCT-1: ページ 2 の鍵 5 と、XObject の鍵 9 が親ツリーに無い
    page1.node.set(PDFName.of('StructParents'), context.obj(0));
    page2.node.set(PDFName.of('StructParents'), context.obj(5));
    const xo = formXObject(context, { StructParent: 9 });
    page2.node.set(
      PDFName.of('Resources'),
      context.obj({ XObject: context.obj({ Fm1: xo }) }),
    );
    page1.node.set(
      PDFName.of('Annots'),
      context.obj([
        // CT-STRUCT-3: StructParent と StructParents の両方を持つ
        link(1, { StructParents: 7 }),
        // CT-STRUCT-4: ページ 1（内容ストリーム）と同じ鍵 0 を持つ
        link(0, { Rect: [72, 600, 200, 620] }),
      ]),
    );
    nums = [0, context.obj([p]), 1, l2];
    // CT-STRUCT-2: 鍵 1 が使われているのに NextKey が 1
    nextKey = 1;
  }

  context.assign(
    rootRef,
    context.obj({
      Type: 'StructTreeRoot',
      K: context.obj([p, l1, l2, fig]),
      ParentTree: context.obj({ Nums: context.obj(nums) }),
      ParentTreeNextKey: nextKey,
    }),
  );
  doc.catalog.set(PDFName.of('StructTreeRoot'), rootRef);
  doc.catalog.set(
    PDFName.of('MarkInfo'),
    context.obj({ Marked: true }),
  );

  const bytes = await doc.save({ useObjectStreams: false, addDefaultPage: false });
  const out = join(fixturesDir, `synthetic-struct-${kind}.pdf`);
  writeFileSync(out, bytes);
  console.log(`wrote ${out}`);
}

await build('good');
await build('bad');
