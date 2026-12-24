#!/usr/bin/env node
/**
 * logical-structure ドメインの合成検体を作る（pdf-verify-mcp#44・#85）。
 *
 * 親ツリーと StructParents・StructParent の組み合わせを、制約 1 件ずつが発火するように組む。
 * 期待値は構築時に分かっている（どの制約を故意に破ったかを書いているのはこのファイル）。
 * `build` の構造要素は親ツリーから参照されるだけの最小のもので、/K で内容を指していない
 * （このドメインは内容ストリームを読まない）。/K と /Pg を持つ検体は `buildPg` が作る。生成は決定論的（時刻を書かない）。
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

/**
 * /Pg の必須（Table 355・Table 357、pdf-verify-mcp#85）の検体。
 *
 * 構造要素の /K に MCID と MCR を置く。内容ストリームには対応する BDC … EMC を書くが、
 * このドメインは内容ストリームを読まないので、判定に効くのは構造木の形だけ。
 *
 * good: どの形も /Pg が決まる
 *   - P1: /K 0、/Pg あり
 *   - P2: /K [MCR(/Pg あり) MCR(/Pg あり)]、要素に /Pg なし（MCR が自分で持つ）
 *   - P3: /K [1 MCR(MCID 3、/Pg なし)]、要素に /Pg あり（MCR は持ち主の /Pg を使う）
 *   - Sect: /K [P4]、/Pg なし（MCID を持たない要素に /Pg は要らない）
 * bad: 故意の違反
 *   - CT-STRUCT-5: P1 は /K 0 で /Pg なし。P4 は /K [2] で /Pg なし、親の Sect に /Pg あり
 *     （祖先の /Pg を当てれば読めてしまう形。当てないので 2 件）
 *   - CT-STRUCT-6: P2 の MCR 2 つのうち 1 つに /Pg がなく、要素にも /Pg がない（1 件）
 *   - P3 は good と同じ（違反にならないことを確かめる対照）
 * claim-bad: /Pg は good と同じで、親ツリーとの対応だけを破る（CT-STRUCT-7）
 *   - ページ 1 の MCID 0 を、P1 ともう 1 つの P が /K に持つ（親ツリーは P1 を指す）
 *   - ページ 2 の MCID 1 を P2 の MCR が持つのに、親ツリーの 1 番目は P3 を指す
 *
 * 親ツリーは、good・bad とも構造木と合うように組む（ページ 1 = [P1 P3 P4 P3]、ページ 2 = [P2 P2]）。
 * 0.10.0 の good・bad は、P3 の MCR と P4 がページ 1 の同じ MCID 2 を持っていた（検体の作りの誤り）。
 */
async function buildPg(kind) {
  // kind: 'good' | 'bad'（/Pg の必須を破る）| 'claim-bad'（/Pg はあるが、親ツリーと合わない）
  const doc = await PDFDocument.create();
  doc.setCreationDate(new Date(0));
  doc.setModificationDate(new Date(0));
  const page1 = doc.addPage([595, 842]);
  const page2 = doc.addPage([595, 842]);
  const context = doc.context;
  const bad = kind === 'bad';
  const claimBad = kind === 'claim-bad';

  for (const page of [page1, page2]) {
    const content = context.register(
      context.stream(
        [0, 1, 2, 3].map((mcid) => `/P <</MCID ${mcid}>> BDC 0 0 m 10 10 l S EMC`).join(' '),
      ),
    );
    page.node.set(PDFName.of('Contents'), content);
  }
  page1.node.set(PDFName.of('StructParents'), context.obj(0));
  page2.node.set(PDFName.of('StructParents'), context.obj(1));

  const rootRef = context.nextRef();
  const sectRef = context.nextRef();
  const mcr = (mcid, pageRef) =>
    context.obj({ Type: 'MCR', MCID: mcid, ...(pageRef ? { Pg: pageRef } : {}) });
  const element = (type, parent, entries) =>
    context.register(context.obj({ Type: 'StructElem', S: type, P: parent, ...entries }));

  const p1 = element('P', rootRef, { K: 0, ...(bad ? {} : { Pg: page1.ref }) });
  const p2 = element('P', rootRef, {
    K: context.obj([mcr(0, page2.ref), mcr(1, bad ? null : page2.ref)]),
  });
  const p3 = element('P', rootRef, { K: context.obj([1, mcr(3, null)]), Pg: page1.ref });
  const p4 = element('P', sectRef, { K: context.obj([2]), ...(bad ? {} : { Pg: page1.ref }) });
  context.assign(
    sectRef,
    context.obj({
      Type: 'StructElem',
      S: 'Sect',
      P: rootRef,
      K: context.obj([p4]),
      ...(bad ? { Pg: page1.ref } : {}),
    }),
  );

  // CT-STRUCT-7（claim-bad）: ページ 1 の MCID 0 を、P1 のほかにもう 1 つの要素が /K に持つ。
  // 親ツリーの 0 番目は P1 を指すので、この要素は親ツリーから届かない（S1000D Issue 4.2 の形）
  const extra = claimBad ? [element('P', rootRef, { K: 0, Pg: page1.ref })] : [];

  context.assign(
    rootRef,
    context.obj({
      Type: 'StructTreeRoot',
      K: context.obj([p1, p2, p3, sectRef, ...extra]),
      ParentTree: context.obj({
        Nums: context.obj([
          0,
          context.obj([p1, p3, p4, p3]),
          1,
          // CT-STRUCT-7（claim-bad）: ページ 2 の MCID 1 は P2 の MCR が持つのに、親ツリーは P3 を指す
          context.obj([p2, claimBad ? p3 : p2]),
        ]),
      }),
      ParentTreeNextKey: 2,
    }),
  );
  doc.catalog.set(PDFName.of('StructTreeRoot'), rootRef);
  doc.catalog.set(PDFName.of('MarkInfo'), context.obj({ Marked: true }));

  const bytes = await doc.save({ useObjectStreams: false, addDefaultPage: false });
  const out = join(
    fixturesDir,
    claimBad ? 'synthetic-struct-claim-bad.pdf' : `synthetic-struct-pg-${kind}.pdf`,
  );
  writeFileSync(out, bytes);
  console.log(`wrote ${out}`);
}

await build('good');
await build('bad');
await buildPg('good');
await buildPg('bad');
await buildPg('claim-bad');
