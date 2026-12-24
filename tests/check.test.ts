/**
 * 検体による回帰。
 *
 * 期待値は**構築時に分かっている正解**（どの writer の版で作ったか）から来ている。
 * 検体の作り方は `fixtures/README.md`。
 *
 * ここで見ているのは「テーブル + 評価器が、既知の違反を既知のとおりに検出するか」であって、
 * 適合の証明ではない。fail が無い検体も「収録した制約の範囲で反証できなかった」に過ぎない。
 */

import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { checkFile } from '../src/check.js';

const fixture = (name: string) => join(import.meta.dirname, '..', 'fixtures', `${name}.pdf`);

describe('font-embedding — writer B-14（W-2/3/4）の是正前後', () => {
  const options = { domains: ['font-embedding'], given: { isSubset: true } };

  it('v0.13.1 の .otf 出力は 4 制約すべてに違反する（CFF を FontFile2 で埋め込む）', async () => {
    const report = await checkFile(fixture('bad-0.13.1'), options);
    expect(report.violations).toBe(8);

    // 「表面が壊れている」ではなく W-2 の実体を捉えていることを確認する
    const container = report.results
      .flatMap((r) => r.failures ?? [])
      .find((f) => f.fact === 'program.container');
    expect(container?.actual).toBe('otto');
    expect(container?.clauses).toContain('R-9.9.1-33');
  });

  it('v0.15.1 の .otf 出力は違反なし（CIDFontType0 + FontFile3 /OpenType）', async () => {
    const report = await checkFile(fixture('good-0.15.1'), options);
    expect(report.violations).toBe(0);
  });

  it('.ttf 入力では W-2 は非該当で W-3/W-4 のみ違反する（分岐が効いている）', async () => {
    const report = await checkFile(fixture('bad-ttf-0.13.1'), options);
    expect(report.violations).toBe(4);

    // 本物の TrueType なので CT-FONT-1 は pass、CT-FONT-2 は not_applicable
    const byId = new Map(report.results.map((r) => [r.constraint, r.status]));
    expect(byId.get('CT-FONT-1')).toBe('pass');
    expect(byId.get('CT-FONT-2')).toBe('not_applicable');
  });

  it('v0.15.1 の .ttf 出力は違反なし（Length1 とサブセットタグが揃う）', async () => {
    const report = await checkFile(fixture('good-ttf-0.15.1'), options);
    expect(report.violations).toBe(0);
  });

  it('SPEC-CONSTRAINTS-CHECK-002 given.isSubset を渡さないと、サブセット前提の制約は判定に到達しない', async () => {
    const report = await checkFile(fixture('bad-0.13.1'), { domains: ['font-embedding'] });
    const subsetRule = report.results.find((r) => r.constraint === 'CT-FONT-3');

    // pass にも fail にも倒さない — 既定値で埋めると沈黙合格か冤罪になる
    expect(subsetRule?.status).toBe('needs_external_fact');
    expect(subsetRule?.missing).toBe('given.isSubset');
  });
});

describe('document-metadata — Info と XMP の等価（§14.3）', () => {
  const options = { domains: ['document-metadata'] };

  it('W-6 是正前の ensure_pdfa 出力は作成日時の不等価を検出される', async () => {
    const report = await checkFile(fixture('base-xmp'), options);
    expect(report.violations).toBe(1);

    const failure = report.results.flatMap((r) => r.failures ?? [])[0];
    expect(failure.clauses).toContain('R-14.3.4-2');
    // 条文の主語は processor なので「違反」と断定しない（specs/18 §1 / F-5）
    expect(failure.traceOnly).toBe(true);
    expect(failure.message).toContain('痕跡');
  });

  it('W-6 是正後の出力では違反が消える', async () => {
    const report = await checkFile(fixture('w6-fixed-base-xmp'), options);
    expect(report.violations).toBe(0);
  });

  it('日時を揃えた対照検体は全制約 pass', async () => {
    const report = await checkFile(fixture('synthetic-good'), options);
    expect(report.violations).toBe(0);
  });

  it('故意に壊した検体は 3 種の違反を検出する', async () => {
    const report = await checkFile(fixture('synthetic-bad'), options);
    const failed = report.results.filter((r) => r.status === 'fail').map((r) => r.constraint);

    expect(failed).toContain('CT-META-1'); // /Subtype を削った
    expect(failed).toContain('CT-META-3'); // /ModDate が D: 形式でない
    expect(failed).toContain('CT-META-6'); // /Trapped が boolean
  });

  it('dc:title の停滞は違反にしない（R-14.3.4 の shall は日時のみ）', async () => {
    // 0.9.1 は Info の title だけ更新して dc:title を据え置くが、それは条文の射程外。
    // 射程を広げすぎると「観測できる差異」を片端から違反にしてしまう（F-7）
    const stale = await checkFile(fixture('bad-meta-0.9.1'), options);
    const synced = await checkFile(fixture('good-meta-0.15.1'), options);
    expect(stale.violations).toBe(synced.violations);
  });
});

describe('annotation — writer の AP 義務 / CR 正規化の是正前後（§12.5）', () => {
  const options = { domains: ['annotation'] };

  it('v0.9.1 の add_annotation は AP 欠落 3 件と単独 LF 1 件を検出される', async () => {
    const report = await checkFile(fixture('bad-annot-0.9.1'), options);
    const failed = report.results.filter((r) => r.status === 'fail');

    // AP は 3 注釈すべて（text / highlight / square のどれも例外に当たらない）
    expect(failed.filter((r) => r.constraint === 'CT-ANNOT-3')).toHaveLength(3);
    expect(failed.filter((r) => r.constraint === 'CT-ANNOT-5')).toHaveLength(1);

    // ISO 32000-1 では AP は Optional。veraPDF の PDF/UA-1 検証では出ない領域である
    const ap = failed.find((r) => r.constraint === 'CT-ANNOT-3');
    expect(ap?.failures?.[0].clauses).toContain('R-12.5.2-11');
  });

  it('v0.16.0 では AP と CR が是正され、残る違反は QuadPoints の 1 件だけ', async () => {
    const report = await checkFile(fixture('good-annot-0.16.0'), options);
    const failed = report.results.filter((r) => r.status === 'fail').map((r) => r.constraint);

    expect(failed).toEqual(['CT-ANNOT-9']);
  });

  it('QuadPoints の Z 順は「時計回り」ではなく nonSimple として観測される', async () => {
    // 左上→右上→左下→右下 は対辺が交差し符号付き面積が 0 になる。
    // 向きが定義できないので、条文の counterclockwise を満たさないとしか言えない
    const report = await checkFile(fixture('good-annot-0.16.0'), options);
    const failure = report.results
      .flatMap((r) => r.failures ?? [])
      .find((f) => f.fact === 'annot.quadPoints.winding');

    expect(failure?.actual).toBe('nonSimple');
    expect(failure?.clauses).toContain('R-12.5.6.10-5');
  });

  it('CT-ANNOT-9 の failure は、誤読を防ぐ note を伴って返る', async () => {
    // 業界がほぼ一様に Z 順で書く以上、この fail は「実装の欠陥」ではない場合が大半になる。
    // note が落ちると、技術的に正しいまま誤読される報告になってしまう
    const report = await checkFile(fixture('good-annot-0.16.0'), options);
    const failure = report.results
      .flatMap((r) => r.failures ?? [])
      .find((f) => f.fact === 'annot.quadPoints.winding');

    expect(failure?.note).toContain('Z 順');
    expect(failure?.note).toContain('欠陥を意味しない');
  });

  it('合成の適合検体は違反ゼロで、どの制約も pass を 1 回以上通る', async () => {
    const report = await checkFile(fixture('synthetic-annot-good'), options);
    expect(report.violations).toBe(0);

    // 「全部 not_applicable だから緑」を防ぐ。適合側を一度も通らない制約は
    // 発火するかどうかしか確かめられていない（[[green-tests-can-be-vacuous]]）
    const passed = new Set(
      report.results.filter((r) => r.status === 'pass').map((r) => r.constraint),
    );
    const all = new Set(report.results.map((r) => r.constraint));
    expect([...all].filter((id) => !passed.has(id))).toEqual([]);
  });

  it('AP の例外 2 つ（Link / 退化 Rect）は not_applicable に落ちる', async () => {
    const report = await checkFile(fixture('synthetic-annot-good'), options);
    const ap = report.results.filter((r) => r.constraint === 'CT-ANNOT-3');

    // Link・退化 Rect・Popup の 3 件。例外が効かなければ fail に化ける
    expect(ap.filter((r) => r.status === 'not_applicable')).toHaveLength(3);
    expect(ap.filter((r) => r.status === 'fail')).toHaveLength(0);
  });

  it('条文どおりの反時計回り QuadPoints は pass する（規則が常に落ちるわけではない）', async () => {
    const report = await checkFile(fixture('synthetic-annot-good'), options);
    const quad = report.results.filter((r) => r.constraint === 'CT-ANNOT-9');

    expect(quad.filter((r) => r.status === 'pass')).toHaveLength(1);
  });

  it('故意に壊した検体では 16 制約が 1 件ずつ以上発火する', async () => {
    const report = await checkFile(fixture('synthetic-annot-bad'), options);
    const failed = new Set(
      report.results.filter((r) => r.status === 'fail').map((r) => r.constraint),
    );

    // CT-ANNOT-3（AP 義務）だけは実装由来の検体（bad-annot-0.9.1）が担う
    for (const n of [1, 2, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17]) {
      expect(failed).toContain(`CT-ANNOT-${n}`);
    }
    expect(failed).not.toContain('CT-ANNOT-3');
  });

  it('/R だけの外観辞書は CT-ANNOT-3 を通り、CT-ANNOT-16（Table 170 N）で落ちる', async () => {
    const report = await checkFile(fixture('synthetic-annot-bad'), options);
    const hasN = report.results.filter((r) => r.constraint === 'CT-ANNOT-16');

    // /AP の有無しか見ない CT-ANNOT-3 では拾えない形。fail は故意に作った 1 件だけ
    expect(hasN.filter((r) => r.status === 'fail')).toHaveLength(1);
    expect(hasN.filter((r) => r.status === 'pass').length).toBeGreaterThan(0);
  });

  it('ラジオボタンの選ばれていないウィジェットの /AS /Off は、親の /V と違っても CT-ANNOT-17 を通る', async () => {
    const report = await checkFile(fixture('synthetic-annot-good'), options);
    const button = report.results.filter((r) => r.constraint === 'CT-ANNOT-17');

    // ラジオボタン 2 つ（/AS a と /AS Off、/V は親の a）とチェックボックス 1 つ。
    // 「/AS は /V と等しい」と読むと、§12.7.5.2.4 の例と同じ形の Off の方が落ちる
    expect(button.filter((r) => r.status === 'pass').map((r) => r.target)).toEqual([
      'page 2 #1 /Widget',
      'page 2 #2 /Widget',
      'page 2 #3 /Widget',
    ]);
  });

  it('親のチェックボックスの /V が Yes で、ウィジェットの /AS が Off なら CT-ANNOT-17 で落ちる', async () => {
    const report = await checkFile(fixture('synthetic-annot-bad'), options);
    const button = report.results.filter((r) => r.constraint === 'CT-ANNOT-17');
    expect(button.filter((r) => r.status === 'fail').map((r) => r.target)).toEqual([
      'page 2 #2 /Widget',
    ]);
  });

  it('ページを跨いだ参照と /NM 重複は、注釈単体ではなくページ全体から判定する', async () => {
    const report = await checkFile(fixture('synthetic-annot-bad'), options);

    // 2 ページから参照される 1 つの辞書は、両ページの subject として 2 回 fail する
    expect(
      report.results.filter((r) => r.constraint === 'CT-ANNOT-13' && r.status === 'fail'),
    ).toHaveLength(2);
    expect(
      report.results.filter((r) => r.constraint === 'CT-ANNOT-14' && r.status === 'fail'),
    ).toHaveLength(2);
  });
});

describe('logical-structure — 親ツリーの鍵（§14.7.5.4、pdf-verify-mcp#44）', () => {
  const options = { domains: ['logical-structure'] };

  it('合成の適合検体は違反ゼロで、7 制約とも pass を通る（同じ形どうしの鍵の共有は違反にしない）', async () => {
    const report = await checkFile(fixture('synthetic-struct-good'), options);
    expect(report.violations).toBe(0);
    expect(report.results.map((r) => [r.constraint, r.status])).toEqual([
      ['CT-STRUCT-1', 'pass'],
      ['CT-STRUCT-2', 'pass'],
      ['CT-STRUCT-3', 'pass'],
      ['CT-STRUCT-4', 'pass'],
      ['CT-STRUCT-5', 'pass'],
      ['CT-STRUCT-6', 'pass'],
      ['CT-STRUCT-7', 'pass'],
    ]);
  });

  it('親ツリーの鍵を故意に壊した検体では 4 制約が発火し、鍵の無いオブジェクトは種類ごとに数える', async () => {
    const report = await checkFile(fixture('synthetic-struct-bad'), options);
    const failures = report.results.flatMap((r) =>
      (r.failures ?? []).map((f) => [r.constraint, f.fact, f.actual]),
    );
    expect(failures).toEqual([
      ['CT-STRUCT-1', 'struct.pages.keyNotInParentTree', 1],
      ['CT-STRUCT-1', 'struct.xobjects.keyNotInParentTree', 1],
      ['CT-STRUCT-2', 'struct.parentTree.nextKeyIsGreaterThanEveryKey', false],
      ['CT-STRUCT-3', 'struct.holders.withBothEntries', 1],
      ['CT-STRUCT-4', 'struct.keys.sharedByContentStreamAndObject', 1],
    ]);
  });

  it('構造木の根が無い文書では、7 制約とも not_applicable になる', async () => {
    const report = await checkFile(fixture('synthetic-good'), options);
    expect(report.results).toHaveLength(7);
    expect(new Set(report.results.map((r) => r.status))).toEqual(new Set(['not_applicable']));
  });
});

describe('logical-structure — /Pg の必須（Table 355・Table 357、pdf-verify-mcp#85）', () => {
  const options = { domains: ['logical-structure'] };

  it('/Pg が決まる形（要素の /Pg・MCR の /Pg・MCID を持たない要素）は、7 制約とも pass を通る', async () => {
    // P1: /K 0 と /Pg。P2: /Pg の無い要素に、/Pg を持つ MCR が 2 つ。
    // P3: /Pg のある要素に、MCID と /Pg の無い MCR。Sect: MCID を持たず /Pg も無い
    const report = await checkFile(fixture('synthetic-struct-pg-good'), options);
    expect(report.violations).toBe(0);
    expect(report.results.map((r) => [r.constraint, r.status])).toEqual([
      ['CT-STRUCT-1', 'pass'],
      ['CT-STRUCT-2', 'pass'],
      ['CT-STRUCT-3', 'pass'],
      ['CT-STRUCT-4', 'pass'],
      ['CT-STRUCT-5', 'pass'],
      ['CT-STRUCT-6', 'pass'],
      ['CT-STRUCT-7', 'pass'],
    ]);
  });

  it('MCID を持つのに /Pg の無い要素と、/Pg の決まらない MCR を数える（祖先の /Pg は当てない）', async () => {
    // P1（根の直下）と P4（/Pg を持つ Sect の子）が /K に MCID を持ち、/Pg が無い。
    // 祖先の /Pg を当てる読み方だと P4 は数に入らず、1 件になる。
    // P2 の MCR 2 つのうち 1 つだけ /Pg が無く、P2 自身にも /Pg が無い
    const report = await checkFile(fixture('synthetic-struct-pg-bad'), options);
    const failures = report.results.flatMap((r) =>
      (r.failures ?? []).map((f) => [r.constraint, f.fact, f.actual, f.clauses]),
    );
    expect(failures).toEqual([
      ['CT-STRUCT-5', 'struct.elements.withMcidButNoPg', 2, ['R-14.7.2-23']],
      ['CT-STRUCT-6', 'struct.mcrs.withoutPg', 1, ['R-14.7.5.2-19']],
    ]);
  });

  it('/K を持たない構造要素だけの文書では、CT-STRUCT-5・6・7 は pass になる', async () => {
    const report = await checkFile(fixture('synthetic-struct-bad'), options);
    expect(
      report.results
        .filter((r) => ['CT-STRUCT-5', 'CT-STRUCT-6', 'CT-STRUCT-7'].includes(r.constraint))
        .map((r) => r.status),
    ).toEqual(['pass', 'pass', 'pass']);
  });
});

describe('logical-structure — 内容項目と親ツリーの突き合わせ（§14.7.5.4、pdf-verify-mcp#85）', () => {
  const options = { domains: ['logical-structure'] };

  it('同じ MCID を 2 つの要素が持つ形と、親ツリーが別の要素を指す形を数える', async () => {
    // ページ 1 の MCID 0 を P1 ともう 1 つの P が /K に持つ（親ツリーは P1 を指す）。
    // ページ 2 の MCID 1 は P2 の MCR が持つのに、親ツリーの 1 番目は P3 を指す。
    // /Pg はすべて決まるので、CT-STRUCT-5・6 は pass のまま
    const report = await checkFile(fixture('synthetic-struct-claim-bad'), options);
    expect(report.results.map((r) => [r.constraint, r.status])).toEqual([
      ['CT-STRUCT-1', 'pass'],
      ['CT-STRUCT-2', 'pass'],
      ['CT-STRUCT-3', 'pass'],
      ['CT-STRUCT-4', 'pass'],
      ['CT-STRUCT-5', 'pass'],
      ['CT-STRUCT-6', 'pass'],
      ['CT-STRUCT-7', 'fail'],
    ]);
    const failures = report.results.flatMap((r) =>
      (r.failures ?? []).map((f) => [f.fact, f.actual, f.clauses]),
    );
    expect(failures).toEqual([
      [
        'struct.contentItems.notNamedByParentTree',
        2,
        ['R-14.7.5.4-7', 'R-14.7.5.4-8', 'R-14.7.5.4-19'],
      ],
    ]);
  });

  it('/Pg が無くてページの決まらない内容項目は、CT-STRUCT-7 では違反にしない', async () => {
    // synthetic-struct-pg-bad は /Pg の無い内容項目を 3 つ持つ。親ツリーは構造木と合っている
    const report = await checkFile(fixture('synthetic-struct-pg-bad'), options);
    expect(report.results.find((r) => r.constraint === 'CT-STRUCT-7')?.status).toBe('pass');
  });
});

describe('レポートは判定の由来を含む', () => {
  it('SPEC-CONSTRAINTS-CHECK-001 パッケージ版とテーブル版を返す', async () => {
    const report = await checkFile(fixture('synthetic-good'), { domains: ['document-metadata'] });

    // 「どの版のテーブルで判定したか」を言えないと決定論の意味がない（specs/18 §4.5）
    expect(report.packageVersion).toMatch(/^\d+\.\d+\.\d+/);
    expect(report.tables).toEqual([{ name: 'document-metadata', version: '1' }]);
  });
});

describe('鍵が導けない暗号化文書', () => {
  const options = { domains: ['document-metadata'] };

  it('SPEC-CONSTRAINTS-CHECK-003 パスワード付きの文書では、全制約が needs_external_fact になる（pass にならない）', async () => {
    const report = await checkFile(fixture('ua-enc-aesv3-pw'), options);

    // 復号器が付かないので fact はすべて null になる。0.5.0 ではその状態が
    // 「違反 0 = pass」に見えていた（CT-META-3 が pass を返していた）。
    expect(report.observation.scope?.encrypted).toBe(true);
    expect(report.observation.scope?.authenticated).toBe(false);

    expect(report.results.every((r) => r.status === 'needs_external_fact')).toBe(true);
    expect(new Set(report.results.map((r) => r.missing))).toEqual(new Set(['given.password']));
    expect(report.violations).toBe(0);
  });

  it('SPEC-CONSTRAINTS-CHECK-003 RC4 系（AESV2）でも同じ経路を通る', async () => {
    const report = await checkFile(fixture('ua-enc-aesv2-pw'), options);
    expect(report.results.every((r) => r.status === 'needs_external_fact')).toBe(true);
  });

  // 空振り検査の対: 「暗号化されている」だけでは落ちない。落とすのは
  // 「鍵が導けない」ときだけである。この対が無いと、上の 2 件は
  // `scope.encrypted` を見ているだけの分岐でも通ってしまう。
  it('SPEC-CONSTRAINTS-CHECK-004 空パスワードで鍵が導ける暗号化文書は、通常どおり判定される', async () => {
    const report = await checkFile(fixture('ua-enc-aesv3'), options);

    expect(report.observation.scope?.encrypted).toBe(true);
    expect(report.observation.scope?.authenticated).toBe(true);

    expect(report.results.some((r) => r.status === 'pass')).toBe(true);
    expect(report.results.filter((r) => r.status === 'needs_external_fact')).toHaveLength(0);
  });
});
