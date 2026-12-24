/**
 * scope `logical-structure` の fact 抽出（ISO 32000-2 §14.7.5.4 の親ツリー）。
 *
 * 文書 1 つ = 1 subject。数えるのは `StructParents`・`StructParent` を持つオブジェクトと、
 * その鍵が親ツリーにあるか（pdf-verify-mcp#44）。0.10.0 から、構造木を下向きに 1 回歩いて、
 * `/Pg` が必須なのに無い構造要素と MCR も数える（§14.7.2 Table 355・§14.7.5.2 Table 357、
 * pdf-verify-mcp#85。`walkStructElements`）。
 *
 * 🔴 **相互参照表の全オブジェクトは走査しない。** ページ → ページの `/Annots` → ページの
 * リソースの XObject（フォーム XObject の中のリソースも）と辿る。S1000D Issue 4.2
 * （290,178 オブジェクト）で、全部を取り出すと 1.5 秒、辿ると 0.6 秒だった（2026-12-13、
 * pdf-reader-mcp の inspect_struct_parents と同じ辿り方）。どのページからも届かない
 * オブジェクトは数えない。注釈の外観ストリームも辿らない（コーパス 2,913 件に
 * `StructParent(s)` を持つ外観ストリームは無かった）。
 *
 * 🔴 **読めなかったものは `null`。** 構造木の根が無い・読めないときは
 * `struct.hasStructTreeRoot` が false で、ほかの fact は null のまま（制約は not_applicable）。
 *
 * 同じ鍵を複数のオブジェクトが持つこと自体は、§14.7.5.4 の文からは違反と言えない。
 * 違反と言えるのは、内容ストリーム（`StructParents`。値は配列でなければならない、
 * R-14.7.5.4-7）と、内容項目であるオブジェクト（`StructParent`。値は参照でなければ
 * ならない、R-14.7.5.4-6）が同じ鍵を持つときだけで、1 つの値が両方を満たせない
 * （2026-12-21 JST、本人の判断）。件数はどちらも fact に持たせる。
 */

import { asDict, get, refKey, resolved, tryResolve } from '@normativepdf/recover';
import {
  type CosDict,
  type CosObject,
  type PdfDocument,
  readPageTree,
  readParentTree,
} from 'normativepdf';
import type { Facts, Subject } from '../types.js';

/** フォーム XObject の入れ子を辿る深さの上限。自分を含むリソースで止まらなくならないため。 */
const MAX_XOBJECT_DEPTH = 16;

/** 辞書、またはストリームの辞書。 */
function dictOf(value: CosObject | null | undefined): CosDict | null {
  if (!value) return null;
  if (value.kind === 'dict') return value;
  return value.kind === 'stream' ? value.dict : null;
}

function integerOf(value: CosObject | undefined): number | null {
  return value?.kind === 'integer' ? value.value : null;
}

function emptyFacts(hasRoot: boolean): Facts {
  return {
    'struct.hasStructTreeRoot': hasRoot,
    'struct.parentTree.reached': null,
    'struct.pages.keyNotInParentTree': null,
    'struct.annotations.keyNotInParentTree': null,
    'struct.xobjects.keyNotInParentTree': null,
    'struct.holders.withBothEntries': null,
    'struct.parentTree.hasNextKey': null,
    'struct.parentTree.nextKeyIsInteger': null,
    'struct.parentTree.nextKeyIsGreaterThanEveryKey': null,
    'struct.keys.heldByMoreThanOneObject': null,
    'struct.keys.sharedByContentStreamAndObject': null,
    'struct.elements.walked': null,
    'struct.elements.unreadable': null,
    'struct.elements.withMcidButNoPg': null,
    'struct.mcrs.withoutPg': null,
    'struct.contentItems.compared': null,
    'struct.contentItems.notCompared': null,
    'struct.contentItems.notNamedByParentTree': null,
  };
}

/**
 * 構造木を根の `/K` から下向きに 1 回歩き、`/Pg` の必須（Table 355・Table 357）に
 * 反する数を数える（pdf-verify-mcp#85）。
 *
 * - `/K` の項目の形は Table 355 のとおりに読む。整数は MCID、`/Type /MCR` の辞書は
 *   マーク付きコンテンツの参照、`/Type /OBJR` の辞書はオブジェクトの参照、それ以外の辞書は
 *   構造要素（`/Type` の無い辞書も構造要素とみなす）。
 * - 🔴 **祖先の構造要素の `/Pg` は当てない。** Table 355・357 が定めているのは、MCR の `/Pg` が
 *   それを持つ構造要素の `/Pg` より優先することだけで、祖先から引き継ぐ決まりは無い
 *   （normativepdf ADR-0011 の決定 4）。
 * - `/Pg` は「項目があるか」だけを見る（値が null・未定義の参照なら無い。R-7.3.7-7・R-7.3.10-13）。
 *   指す先がページかどうかは見ない。読めなかった参照は「ある」と数える（無いとは言えないため）。
 * - 同じ参照に 2 度目に出会ったら、その先は歩かない（循環で止まらなくならないため）。
 *   読めなかった参照は `unreadable` に数え、その先は検査していない。
 * - 再帰ではなく積んで歩く。S1000D Issue 4.2 の構造要素は 202,559 個ある。
 */
async function walkStructElements(
  doc: PdfDocument,
  root: CosDict,
  parentTreeEntries: ReadonlyMap<number, CosObject>,
): Promise<{
  walked: number;
  unreadable: number;
  mcidNoPg: number;
  mcrNoPg: number;
  compared: number;
  notCompared: number;
  notNamed: number;
}> {
  const counts = {
    walked: 0,
    unreadable: 0,
    mcidNoPg: 0,
    mcrNoPg: 0,
    compared: 0,
    notCompared: 0,
    notNamed: 0,
  };
  const seen = new Set<string>();
  const stack: CosObject[] = [];

  // --- 親ツリーとの突き合わせ（CT-STRUCT-7、pdf-verify-mcp#85）
  // 内容項目（MCID）ごとに、その内容ストリームの鍵で親ツリーの配列を引き、MCID 番目が
  // この構造要素を指しているかを見る（R-14.7.5.4-7・-8・-19）。向きは構造木 → 親ツリーだけ。
  // 比べられないもの（要素が間接オブジェクトでない・ページが決まらない・内容ストリームに
  // StructParents が無い・鍵が親ツリーに無い・値が配列でない）は notCompared に数え、
  // 違反にしない。鍵が親ツリーに無いことは CT-STRUCT-1、/Pg が無いことは CT-STRUCT-5・6 が見る。

  /** 内容ストリーム（ページ、または /Stm）の参照 → StructParents の鍵。 */
  const streamKeys = new Map<string, number | null>();
  const structParentsOf = async (stream: CosObject | undefined): Promise<number | null> => {
    if (stream === undefined) return null;
    const cacheKey = stream.kind === 'ref' ? refKey(stream) : null;
    if (cacheKey !== null) {
      const cached = streamKeys.get(cacheKey);
      if (cached !== undefined) return cached;
    }
    const lookup = await tryResolve(doc, stream);
    const key = lookup.unreadable ? null : integerOf(get(dictOf(lookup.value), 'StructParents'));
    if (cacheKey !== null) streamKeys.set(cacheKey, key);
    return key;
  };

  /** 親ツリーの鍵 → 配列の項目（配列でなければ null）。 */
  const parentArrays = new Map<number, readonly CosObject[] | null>();
  const parentArrayOf = async (key: number): Promise<readonly CosObject[] | null> => {
    const cached = parentArrays.get(key);
    if (cached !== undefined) return cached;
    const lookup = await tryResolve(doc, parentTreeEntries.get(key));
    const items = lookup.value?.kind === 'array' ? lookup.value.items : null;
    parentArrays.set(key, items);
    return items;
  };

  /** 1 つの内容項目を親ツリーと比べる。`stream` は内容があるページか /Stm。 */
  const compare = async (
    element: CosObject,
    stream: CosObject | undefined,
    mcid: number | null,
  ): Promise<void> => {
    const key = element.kind === 'ref' && mcid !== null ? await structParentsOf(stream) : null;
    const items = key === null ? null : await parentArrayOf(key);
    if (element.kind !== 'ref' || mcid === null || items === null) {
      counts.notCompared += 1;
      return;
    }
    counts.compared += 1;
    const named = items[mcid];
    if (named?.kind !== 'ref' || refKey(named) !== refKey(element)) counts.notNamed += 1;
  };

  /** `/K` の値（1 項目か配列）を、解決前の項目の並びにする。 */
  const kidsOf = async (dict: CosDict): Promise<readonly CosObject[]> => {
    const raw = get(dict, 'K');
    if (raw === undefined) return [];
    const lookup = await tryResolve(doc, raw);
    if (lookup.unreadable) {
      counts.unreadable += 1;
      return [];
    }
    if (lookup.value === null) return [];
    return lookup.value.kind === 'array' ? lookup.value.items : [raw];
  };

  const hasPg = async (dict: CosDict): Promise<boolean> => {
    const raw = get(dict, 'Pg');
    if (raw === undefined) return false;
    const lookup = await tryResolve(doc, raw);
    return lookup.unreadable || lookup.value !== null;
  };

  // 根の /K は構造要素か、その配列（Table 354）。それ以外の形の項目は数えない
  const rootKids = await kidsOf(root);
  for (let i = rootKids.length - 1; i >= 0; i--) stack.push(rootKids[i] as CosObject);

  while (stack.length > 0) {
    const raw = stack.pop() as CosObject;
    if (raw.kind === 'ref') {
      const key = refKey(raw);
      if (seen.has(key)) continue;
      seen.add(key);
    }
    const lookup = await tryResolve(doc, raw);
    if (lookup.unreadable) {
      counts.unreadable += 1;
      continue;
    }
    const element = asDict(lookup.value);
    if (element === null) continue;
    counts.walked += 1;

    const elementHasPg = await hasPg(element);
    const elementPg = get(element, 'Pg');
    let hasMcid = false;
    const children: CosObject[] = [];
    /** MCR 1 つ。/Stm があれば内容はそこに、無ければ MCR か要素の /Pg のページにある（R-14.7.5.2-22）。 */
    const visitMcr = async (mcr: CosDict): Promise<void> => {
      const mcrHasPg = await hasPg(mcr);
      if (!elementHasPg && !mcrHasPg) counts.mcrNoPg += 1;
      const stream = get(mcr, 'Stm') ?? (mcrHasPg ? get(mcr, 'Pg') : elementPg);
      await compare(raw, stream, integerOf(get(mcr, 'MCID')));
    };
    for (const item of await kidsOf(element)) {
      if (item.kind === 'integer') {
        hasMcid = true;
        await compare(raw, elementPg, item.value);
        continue;
      }
      if (item.kind === 'dict') {
        const type = get(item, 'Type');
        const typeName = type?.kind === 'name' ? type.value : null;
        if (typeName === 'MCR') {
          await visitMcr(item);
          continue;
        }
        if (typeName === 'OBJR') continue;
        children.push(item);
        continue;
      }
      if (item.kind !== 'ref') continue;
      // 参照の先が MCR・OBJR のこともある。ここで形を見て、構造要素だけを積む
      const target = await tryResolve(doc, item);
      if (target.unreadable) {
        counts.unreadable += 1;
        continue;
      }
      if (target.value?.kind === 'integer') {
        hasMcid = true;
        await compare(raw, elementPg, target.value.value);
        continue;
      }
      const dict = asDict(target.value);
      if (dict === null) continue;
      const type = get(dict, 'Type');
      const typeName = type?.kind === 'name' ? type.value : null;
      if (typeName === 'MCR') {
        await visitMcr(dict);
        continue;
      }
      if (typeName === 'OBJR') continue;
      children.push(item);
    }
    if (hasMcid && !elementHasPg) counts.mcidNoPg += 1;
    for (let i = children.length - 1; i >= 0; i--) stack.push(children[i] as CosObject);
  }
  return counts;
}

export async function extractLogicalStructureFacts(
  doc: PdfDocument,
  given: Facts,
): Promise<Subject[]> {
  const subject = (facts: Facts): Subject[] => [
    { label: '(document)', scope: 'logical-structure', facts: { ...facts, ...given } },
  ];

  const catalog = asDict(await doc.getCatalog().catch(() => undefined));
  const rootRaw = catalog === null ? undefined : get(catalog, 'StructTreeRoot');
  const root = asDict(await resolved(doc, rootRaw));
  if (rootRaw === undefined || root === null) return subject(emptyFacts(false));

  const facts = emptyFacts(true);
  const parentTree = await readParentTree(doc, rootRaw);
  facts['struct.parentTree.reached'] = parentTree.reached;
  const keys = new Set(parentTree.tree.entries.map((entry) => entry.key));

  // Table 354: /ParentTreeNextKey は任意。あるときだけ R-14.7.5.4-9 を見る
  const nextKeyRaw = await resolved(doc, get(root, 'ParentTreeNextKey'));
  facts['struct.parentTree.hasNextKey'] = nextKeyRaw !== null;
  if (nextKeyRaw !== null) {
    const nextKey = integerOf(nextKeyRaw);
    facts['struct.parentTree.nextKeyIsInteger'] = nextKey !== null;
    if (nextKey !== null) {
      facts['struct.parentTree.nextKeyIsGreaterThanEveryKey'] = [...keys].every(
        (key) => nextKey > key,
      );
    }
  }

  // 鍵ごとに、内容ストリーム（StructParents）とオブジェクト（StructParent）の数
  const holders = new Map<number, { streams: number; objects: number }>();
  const missing = { page: 0, annotation: 0, xobject: 0 };
  let both = 0;
  const hold = (key: number, kind: 'streams' | 'objects'): boolean => {
    const entry = holders.get(key) ?? { streams: 0, objects: 0 };
    entry[kind] += 1;
    holders.set(key, entry);
    return !keys.has(key);
  };

  const tree = await readPageTree({
    resolve: (value) => doc.resolve(value),
    getCatalog: () => doc.getCatalog(),
  }).catch(() => null);
  const pages = tree?.pages ?? [];

  // 1. ページ（StructParents）
  for (const page of pages) {
    const parents = integerOf(get(page.dict, 'StructParents'));
    const parent = integerOf(get(page.dict, 'StructParent'));
    if (parents !== null && parent !== null) both += 1;
    if (parents !== null && hold(parents, 'streams')) missing.page += 1;
  }

  // 2. ページの /Annots の注釈（StructParent）
  for (const page of pages) {
    const annots = await resolved(doc, get(page.dict, 'Annots'));
    if (annots?.kind !== 'array') continue;
    for (const item of annots.items) {
      const annotation = asDict(await resolved(doc, item));
      if (annotation === null) continue;
      const parent = integerOf(get(annotation, 'StructParent'));
      const parents = integerOf(get(annotation, 'StructParents'));
      if (parent !== null && parents !== null) both += 1;
      if (parent !== null && hold(parent, 'objects')) missing.annotation += 1;
    }
  }

  // 3. ページのリソースの XObject（フォーム XObject の中のリソースも）
  const seen = new Set<number>();
  const walkResources = async (resources: CosObject | undefined, depth: number): Promise<void> => {
    if (resources === undefined || depth > MAX_XOBJECT_DEPTH) return;
    const xobjects = asDict(
      await resolved(doc, get(asDict(await resolved(doc, resources)), 'XObject')),
    );
    if (xobjects === null) return;
    for (const value of xobjects.entries.values()) {
      if (value.kind === 'ref') {
        if (seen.has(value.objectNumber)) continue;
        seen.add(value.objectNumber);
      }
      const xobject = dictOf(await resolved(doc, value));
      if (xobject === null) continue;
      const parents = integerOf(get(xobject, 'StructParents'));
      const parent = integerOf(get(xobject, 'StructParent'));
      if (parents !== null && parent !== null) both += 1;
      if (parents !== null && hold(parents, 'streams')) missing.xobject += 1;
      if (parent !== null && hold(parent, 'objects')) missing.xobject += 1;
      const subtype = get(xobject, 'Subtype');
      if (subtype?.kind === 'name' && subtype.value === 'Form') {
        await walkResources(get(xobject, 'Resources'), depth + 1);
      }
    }
  };
  for (const page of pages) {
    // /Resources は継承できる（§7.7.3.4）。いちばん近い祖先のものを使う
    let resources = get(page.dict, 'Resources');
    for (const ancestor of page.ancestors) {
      if (resources !== undefined) break;
      resources = get(ancestor, 'Resources');
    }
    await walkResources(resources, 0);
  }

  const shared = [...holders.values()];
  facts['struct.pages.keyNotInParentTree'] = missing.page;
  facts['struct.annotations.keyNotInParentTree'] = missing.annotation;
  facts['struct.xobjects.keyNotInParentTree'] = missing.xobject;
  facts['struct.holders.withBothEntries'] = both;
  facts['struct.keys.heldByMoreThanOneObject'] = shared.filter(
    (h) => h.streams + h.objects > 1,
  ).length;
  facts['struct.keys.sharedByContentStreamAndObject'] = shared.filter(
    (h) => h.streams > 0 && h.objects > 0,
  ).length;

  // 構造要素の /Pg の必須（Table 355・Table 357、pdf-verify-mcp#85）
  // 親ツリーとの突き合わせ（§14.7.5.4、CT-STRUCT-7）も同じ歩きで数える
  const elements = await walkStructElements(
    doc,
    root,
    new Map(parentTree.tree.entries.map((entry) => [entry.key, entry.value])),
  );
  facts['struct.elements.walked'] = elements.walked;
  facts['struct.elements.unreadable'] = elements.unreadable;
  facts['struct.elements.withMcidButNoPg'] = elements.mcidNoPg;
  facts['struct.mcrs.withoutPg'] = elements.mcrNoPg;
  facts['struct.contentItems.compared'] = elements.compared;
  facts['struct.contentItems.notCompared'] = elements.notCompared;
  facts['struct.contentItems.notNamedByParentTree'] = elements.notNamed;
  return subject(facts);
}
