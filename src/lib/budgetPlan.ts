// 来月の予算の案。「過去の平均を並べる」のではなく、収入に収まる額を先に決めてから、分類に割り振る。
//   1. 使える額 = 収入 − 固定費 − 予備（急な出費のため）− もう決めてある予算
//   2. いつもの使い方 = 直近 3 期間（新しいほど重く）。一度きりの大きな出費はならしてから使う
//   3. もう記録してある来月の予定は、使うと決まっているお金として先に取る
//   4. 足りない分は、減らしやすい中分類（外食・飲み会・娯楽など）から減らす。食料品・日用品・病院・電車は最後まで守る
//   5. それでも収まらなければ、収まらないと伝える（数字だけ収入に合わせて、守れない予算を出さない）
// 減らしやすさの値は adviceRules.ts（BUDGET_PLAN）。

import { BUDGET_PLAN } from './adviceRules';

export interface PlanSub {
  parentId: string;
  name: string;
  /** 直近の期間の実績（新しい順。記録を始める前の期間は null） */
  history: (number | null)[];
  /** 来月の期間にもう記録してある額 */
  committed: number;
}

export interface PlanLine {
  parentId: string;
  /** 今のままの見込み（いつもの使い方と、記録済みの予定の大きいほう） */
  predicted: number;
  committed: number;
  suggested: number;
  /** 案のいちばん大きな理由（1 行） */
  reason: string;
}

export interface BudgetPlan {
  income: number;
  fixed: number;
  /** 収入 − 固定費 */
  available: number;
  /** 予備（予算に入れずに残す額） */
  reserve: number;
  /** 来月の予算の合計（決めてある予算 + 案） */
  total: number;
  /** 収入 − 固定費 − 予算の合計（マイナスなら足りない） */
  left: number;
  lines: PlanLine[];
}

const yen = (n: number) => `¥${Math.round(n).toLocaleString('en-US')}`;
const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);

/** いつもの使い方: 3:2:1 の重み付き平均。ふだん（中央値）の 2 倍を超える分は一度きりとみて数えない */
export function typicalSpend(history: (number | null)[]): number {
  const vals = history.filter((v): v is number => v !== null);
  if (vals.length === 0) return 0;
  const s = [...vals].sort((a, b) => a - b);
  const mid = s.length >> 1;
  const median = s.length % 2 ? s[mid]! : (s[mid - 1]! + s[mid]!) / 2;
  const cap = vals.length === 1 ? vals[0]! : Math.max(median * 2, Math.min(sum(vals) / vals.length, BUDGET_PLAN.irregularMax));
  let total = 0, w = 0;
  history.forEach((v, i) => {
    if (v === null) return;
    const k = Math.max(1, 3 - i);
    total += Math.min(v, cap) * k;
    w += k;
  });
  return Math.round(total / w);
}

const keepOf = (name: string) => BUDGET_PLAN.keep[name] ?? BUDGET_PLAN.keepDefault;

/** fixedBudgets: もう決めてある来月の予算（大分類の ID → 額）。その分類は変えない */
export function planBudget(input: { income: number; fixed: number; subs: PlanSub[]; fixedBudgets: Map<string, number> }): BudgetPlan {
  const { income, fixed, fixedBudgets } = input;
  const available = income - fixed;
  const known = income > 0; // 収入が分からなければ、収める先がないので「いつもの使い方」をそのまま案にする
  const subs = input.subs.map((s) => {
    const usual = typicalSpend(s.history);
    const target = Math.max(usual, s.committed);
    return { ...s, usual, target, soft: Math.max(usual * keepOf(s.name), s.committed), plan: target };
  });
  const open = subs.filter((s) => !fixedBudgets.has(s.parentId));
  const decided = sum([...fixedBudgets.values()]);
  const room = available - decided;
  let reserve = known ? Math.max(0, Math.floor((available * BUDGET_PLAN.reserveRatio) / 1000) * 1000) : 0;

  if (known) {
    // from → to の間で、合計が limit に収まるところまで同じ割合で下げる
    const squeeze = (limit: number, to: (s: (typeof open)[number]) => number) => {
      const over = sum(open.map((s) => s.plan)) - limit;
      if (over <= 0) return;
      const slack = sum(open.map((s) => s.plan - to(s)));
      const k = slack > 0 ? Math.min(1, over / slack) : 0;
      for (const s of open) s.plan -= (s.plan - to(s)) * k;
    };
    squeeze(room - reserve, (s) => s.soft);
    squeeze(room, (s) => s.soft); // 予備を崩しても
    // 楽しみの分は、もう記録してある予定まで下げる（暮らしに要る分は守る）
    squeeze(room, (s) => (keepOf(s.name) >= BUDGET_PLAN.essentialKeep ? s.soft : s.committed));
  }

  const parents = [...new Set(subs.map((s) => s.parentId))];
  const build = (round: (v: number) => number): PlanLine[] => parents.map((parentId) => {
    const mine = subs.filter((s) => s.parentId === parentId);
    const committed = sum(mine.map((s) => s.committed));
    const cut = [...mine].sort((a, b) => (b.target - b.plan) - (a.target - a.plan))[0]!;
    const dropped = mine.filter((s) => s.committed === 0 && (s.history[0] ?? 0) - s.usual >= BUDGET_PLAN.oneOffMin).sort((a, b) => b.history[0]! - a.history[0]!)[0];
    const parts: string[] = [];
    if (committed > 0) parts.push(`もう ${yen(committed)} 記録済み`);
    if (cut.target - cut.plan >= 1000) parts.push(`${cut.name}を ${yen(Math.round(cut.target / 1000) * 1000)} → ${yen(Math.floor(cut.plan / 1000 + 1e-6) * 1000)} に`);
    else if (dropped) parts.push(`先月の${dropped.name} ${yen(dropped.history[0]!)} は毎月ではないとみて計算`);
    return {
      parentId, committed, predicted: sum(mine.map((s) => s.target)),
      suggested: Math.max(committed, round(sum(mine.map((s) => s.plan)) / 1000) * 1000),
      reason: parts.join(' · ') || (sum(mine.map((s) => s.target)) < 1500 ? 'ふだんほとんど使っていないため、必要なときは予備から' : 'いつもどおりの額'),
    };
  });
  const totalOf = (ls: PlanLine[]) => decided + sum(ls.filter((l) => !fixedBudgets.has(l.parentId)).map((l) => l.suggested));
  let lines = build(Math.ceil);
  if (known && totalOf(lines) > available - reserve) lines = build((v) => Math.floor(v + 1e-6));
  const total = totalOf(lines);
  const left = available - total;
  reserve = Math.max(0, Math.min(reserve, left));
  return { income, fixed, available, reserve, total, left, lines };
}
