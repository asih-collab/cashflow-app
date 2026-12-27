import { describe, expect, it } from 'vitest';
import { planBudget, typicalSpend, type PlanSub } from '../../src/lib/budgetPlan';

const sub = (parentId: string, name: string, history: (number | null)[], committed = 0): PlanSub => ({ parentId, name, history, committed });
const plan = (income: number, fixed: number, subs: PlanSub[], fixedBudgets = new Map<string, number>()) => planBudget({ income, fixed, subs, fixedBudgets });
const line = (p: ReturnType<typeof plan>, id: string) => p.lines.find((l) => l.parentId === id)!;

describe('いつもの使い方', () => {
  it('新しいほど重い平均。一度きりの大きな出費はならす', () => {
    expect(typicalSpend([30000, 30000, 30000])).toBe(30000);
    expect(typicalSpend([40000, 30000, 20000])).toBe(Math.round((120000 + 60000 + 20000) / 6));
    expect(typicalSpend([150000, 1000, 0])).toBeLessThan(10000);
    expect(typicalSpend([50000, null, null])).toBe(50000); // 使い始めは、その期間だけ
    expect(typicalSpend([null, null, null])).toBe(0);
  });
});

describe('予算の案', () => {
  const usual = [
    sub('food', '食料品', [50000, 50000, 50000]), sub('food', '外食', [60000, 60000, 60000]),
    sub('social', '飲み会', [50000, 50000, 50000]), sub('daily', '日用雑貨', [20000, 20000, 20000]),
  ];
  it('収入に収まるなら、いつもの額のまま', () => {
    const p = plan(400000, 200000, usual);
    expect(p.total).toBe(180000);
    expect(p.left).toBe(20000);
    expect(line(p, 'food').suggested).toBe(110000);
  });
  it('足りなければ合計を収入の中に収め、予備も残す。外食・飲み会を多く減らし、食料品・日用品は守る', () => {
    const p = plan(400000, 260000, usual); // 使える額 140,000、いつもは 180,000
    expect(p.total).toBeLessThanOrEqual(140000 - 7000);
    expect(p.total).toBeGreaterThan(125000);
    expect(line(p, 'social').suggested / 50000).toBeLessThan(0.7);
    expect(line(p, 'daily').suggested / 20000).toBeGreaterThanOrEqual(0.8);
    expect(line(p, 'food').reason).toContain('外食を ¥60,000 →');
  });
  it('さまざまな収入で、収まると言ったら必ず収まっている', () => {
    for (let income = 200000; income <= 500000; income += 7300) {
      const p = plan(income, 200000, usual);
      expect(p.total + p.left).toBe(income - 200000);
      expect(p.total).toBe(p.lines.reduce((a, l) => a + l.suggested, 0));
      if (income - 200000 >= 100000) expect(p.left).toBeGreaterThanOrEqual(0);
    }
  });
  it('記録済みの予定は減らさない。収まらなければ、足りない額を出す（収まったことにしない）', () => {
    const p = plan(300000, 200000, [...usual.slice(0, 1), sub('social', '飲み会', [50000, 50000, 50000], 90000)]);
    expect(line(p, 'social').suggested).toBe(90000);
    expect(line(p, 'food').suggested).toBeGreaterThanOrEqual(42000);
    expect(p.left).toBeLessThan(0);
    expect(p.reserve).toBe(0);
  });
  it('もう決めてある予算は変えず、残りで割り振る', () => {
    const p = plan(400000, 260000, usual, new Map([['social', 45000]]));
    expect(p.total).toBeLessThanOrEqual(140000);
    expect(p.total).toBe(45000 + line(p, 'food').suggested + line(p, 'daily').suggested);
  });
  it('収入が分からなければ、いつもの額を案にする', () => {
    expect(plan(0, 0, usual).total).toBe(180000);
  });
});
