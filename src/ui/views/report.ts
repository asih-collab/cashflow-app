// 月終わりのふり返りと来月の見通し。その人の記録だけから、この端末の中で計算する（lib/monthlyReport.ts）
import { h } from '../dom';
import { yen } from '../../lib/money';
import { monthLabel } from '../../lib/debt';
import type { AppContext } from '../context';
import { icon } from '../icons';
import { toast } from '../toast';
import { renderItems } from '../adviceList';

const signed = (v: number) => `${v > 0 ? '+' : v < 0 ? '−' : ''}${yen(Math.abs(v))}`;

export function renderReport(ctx: AppContext): HTMLElement {
  const { store } = ctx;
  const r = store.monthlyReport();
  const root = h('div', { 'data-testid': 'report' },
    h('div', { class: 'row' }, h('a', { href: '#/summary', style: 'display:inline-flex', 'aria-label': '戻る' }, icon('back')), h('h1', { class: 'grow', style: 'margin:0 0 0 8px' }, 'ふり返りと見通し')),
  );
  if (!r) {
    root.appendChild(h('div', { class: 'card muted small' }, '予算期間が 1 回終わると、ここにふり返りと来月の見通しが出ます。'));
    return root;
  }
  void store.markReportSeen(r.period.start);

  // ふり返り
  root.appendChild(h('h2', null, `${r.period.label}のふり返り`));
  root.appendChild(h('div', { class: 'card', 'data-testid': 'report-actual' },
    h('div', { class: 'row' }, h('span', { class: 'grow' }, '収入'), h('span', { class: 'amount is-income' }, `+${yen(r.income)}`)),
    h('div', { class: 'row' }, h('span', { class: 'grow' }, '固定費・返済・積立'), h('span', { class: 'amount' }, yen(r.fixed))),
    h('div', { class: 'row' }, h('span', { class: 'grow' }, '変動費', r.prevVariable !== null && r.prevVariable > 0 ? h('span', { class: 'muted small' }, `（前の期間 ${yen(r.prevVariable)}）`) : null), h('span', { class: 'amount' }, yen(r.variable))),
    h('div', { class: 'row', style: 'margin-top:6px;font-weight:700' }, h('span', { class: 'grow' }, '収支'), h('span', { class: 'amount' + (r.balance < 0 ? ' neg' : ''), 'data-testid': 'report-balance' }, signed(r.balance))),
    h('div', { class: 'muted small', style: 'margin-top:6px' }, `使わない日 ${r.noSpendDays} 日 / ${r.trackedDays} 日`),
  ));

  // アドバイスと役立ち情報
  root.appendChild(h('h2', null, 'あなたへのアドバイス'));
  root.appendChild(r.tips.length > 0 ? renderItems(store, r.tips, r.period.start, 'report-tips') : h('div', { class: 'card muted small' }, '特に気になる点はありません。この調子で。'));

  // 来月の見通し
  root.appendChild(h('h2', null, `来月（${r.next.label}）の見通し`));
  const f = r.forecast;
  root.appendChild(h('div', { class: 'card', 'data-testid': 'report-forecast' },
    h('div', { class: 'row' }, h('span', { class: 'grow' }, '収入（自動記録）'), h('span', { class: 'amount is-income' }, `+${yen(f.income)}`)),
    h('div', { class: 'row' }, h('span', { class: 'grow' }, '固定費（自動記録と、毎月手入力している分）'), h('span', { class: 'amount' }, yen(f.fixed))),
    h('div', { class: 'row' }, h('span', { class: 'grow' }, '変動費（今のままの場合）'), h('span', { class: 'amount' }, yen(f.variable))),
    h('div', { class: 'row', style: 'margin-top:6px;font-weight:700' }, h('span', { class: 'grow' }, '収支の見込み'), h('span', { class: 'amount' + (f.balance < 0 ? ' neg' : ''), 'data-testid': 'report-forecast-balance' }, signed(f.balance))),
    r.events.length > 0 ? h('div', { class: 'small', style: 'margin-top:8px' }, `ほかに予定: ${r.events.map((e) => `${e.label} ${yen(e.amount)}`).join('・')}（${monthLabel(r.next.end.slice(0, 7))}。ボーナスなどから）`) : null,
  ));

  if (r.lines.length > 0) {
    const p = r.plan;
    const missing = r.lines.filter((l) => l.nextBudget === null && l.suggested > 0);
    const row = (label: string, value: string, cls = '', testid = '') => h('div', { class: 'row' }, h('span', { class: 'grow' }, label), h('span', { class: 'amount ' + cls, ...(testid ? { 'data-testid': testid } : {}) }, value));
    root.appendChild(h('h2', null, missing.length > 0 ? '来月の予算の案' : '来月の予算'));
    const box = h('div', { class: 'card', 'data-testid': 'report-plan' });
    if (p.income > 0) {
      const over = p.left < 0;
      box.append(
        row('使える額（収入 − 固定費）', signed(p.available), p.available < 0 ? 'neg' : ''),
        row('予算の合計', yen(p.total), over ? 'neg' : '', 'report-plan-total'),
        h('div', { class: 'row', style: 'margin-top:6px;font-weight:700' }, h('span', { class: 'grow' }, over ? '足りない額' : '残り（予備）'), h('span', { class: 'amount' + (over ? ' neg' : ''), 'data-testid': 'report-plan-left' }, yen(Math.abs(p.left)))),
        h('div', { class: 'small', style: 'margin-top:8px', 'data-testid': 'report-plan-note' }, over
          ? `収入に収まりません。${missing.length > 0 ? '楽しみの分をもう記録してある予定だけにしても、' : 'このままだと '}${yen(-p.left)} 足りません。`
          : `収入に収まっています。残りは、病院や急な出費のための予備です。`),
      );
      if (over && r.upcoming.length > 0) {
        box.appendChild(h('div', { class: 'small', style: 'margin-top:8px', 'data-testid': 'report-plan-upcoming' }, h('b', null, 'まだ動かせる予定: '),
          r.upcoming.slice(0, 4).map((u) => `${Number(u.date.slice(5, 7))}/${Number(u.date.slice(8))} ${u.name} ${yen(u.amount)}`).join('、')));
      }
    } else {
      box.append(row('予算の合計', yen(p.total), '', 'report-plan-total'),
        h('div', { class: 'small', style: 'margin-top:8px' }, '来月の収入が分からないため、収まるかは確かめられません。「固定費・定期の収入」に給料を登録すると、収入に収まる案になります。'));
    }
    root.appendChild(box);

    const table = h('div', { class: 'card tight budget-lines', 'data-testid': 'report-lines' });
    for (const l of r.lines) {
      table.appendChild(h('div', { class: 'list-item', 'data-testid': `report-line-${l.name}` },
        h('div', { class: 'row' },
          h('span', { class: 'grow', style: 'font-weight:700' }, l.name),
          h('span', { class: 'amount', style: 'font-size:18px;white-space:nowrap' }, l.nextBudget !== null ? yen(l.nextBudget) : `案 ${yen(l.suggested)}`),
        ),
        h('div', { class: 'recent-meta', style: 'white-space:normal' }, `先月 ${yen(l.actual)}${l.budget !== null ? ` / 予算 ${yen(l.budget)}` : ''}`),
        l.nextBudget === null ? h('div', { class: 'recent-meta', style: 'white-space:normal' }, l.reason) : null,
      ));
    }
    root.appendChild(table);
    if (missing.length > 0) {
      root.appendChild(h('button', { class: 'btn primary big', type: 'button', 'data-testid': 'report-apply-budget', style: 'margin-top:4px', onClick: async () => {
        for (const l of missing) await store.setBudget(l.id, r.next.start, l.suggested);
        toast(`来月の予算を ${missing.length} つ入れました（予算の画面で直せます）`);
      } }, 'この案で予算を入れる'));
      root.appendChild(h('div', { class: 'muted small', style: 'margin-top:6px' }, '案の考え方: 直近 3 期間の使い方から、一度きりの大きな出費を除き、記録済みの予定を先に取り分けます。足りない分は外食・飲み会・娯楽などから減らし、食料品・日用品・病院・電車は守ります。'));
    }
  }

  root.appendChild(h('div', { class: 'muted small', style: 'margin:16px 0' }, 'この画面は、あなたの記録だけを使って、この iPhone の中で計算しています（ほかの人には見えません）。'));
  return root;
}
