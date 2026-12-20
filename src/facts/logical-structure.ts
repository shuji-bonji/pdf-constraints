/**
 * scope `logical-structure` の fact 抽出（ISO 32000-2 §14.7.5.4 の親ツリー）。
 *
 * 文書 1 つ = 1 subject。数えるのは `StructParents`・`StructParent` を持つオブジェクトと、
 * その鍵が親ツリーにあるか（pdf-verify-mcp#44）。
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

import { asDict, get, resolved } from '@normativepdf/recover';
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
  };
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
  return subject(facts);
}
