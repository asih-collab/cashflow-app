import { h } from '../dom';
import { yen } from '../../lib/money';
import { periodFor } from '../../lib/period';
import { statsFor, perDaySoFar, dailyTotals } from '../../lib/stats';
import { renderDailyChart } from '../dailyChart';
import { budgetStatus } from '../../lib/budget';
import { toDateString } from '../../lib/period';
import { categoryById } from '../../lib/categories';
import type { AppContext } from '../context';
import { toast } from '../toast';
import { INSTALL_STEPS, isIOS, isStandalone } from '../install';
import { syncStatusText } from './settings';
import { artworkElement } from '../art';
import { icon } from '../icons';
import { renderDebtCard } from '../debtCard';
import { goalCard } from './goals';
import { goalLabel } from '../../lib/goal';
import { challengeStatus, formatChallenge } from '../../lib/challenge';
import { monthLabel } from '../../lib/debt';
import { HOME_ADVICE_COUNT, renderAdviceList, renderDailyAdviceList } from '../adviceList';

const INSTALL_DISMISSED_KEY = 'cf.installHintDismissed';
const WEEK = ['SUN', 'MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT'];
/** 日別グラフで選んでいる日（画面を描き直しても保つ） */
let selectedDay: string | null = null;

export function renderHome(ctx: AppContext): HTMLElement {
  const { store } = ctx;
  const period = periodFor(new Date(), store.settings.month_start_day);
  const stats = statsFor(store.transactions, store.categories, period);
  const root = h('div', { 'data-testid': 'home' });

  const now = new Date();
  const MONTHS = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];
  const elapsed = period.totalDays - period.daysLeft + 1;
  root.appendChild(
    h('div', { class: 'masthead' },
      h('span', { class: 'title', 'data-testid': 'period-label' }, `${period.label}の支出`),
      h('span', { class: 'mono' }, `${MONTHS[now.getMonth()]} ${String(now.getDate()).padStart(2, '0')} · ${now.getFullYear()}`),
    ),
  );

  // 主役: 予算があれば「今月あと使える額」、なければ今月の変動費合計
  const bs = budgetStatus(store.budgets, store.transactions, store.categories, period);
  const shown = bs.hasBudget ? bs.remaining : stats.variableTotal;
  // 予算がないとき: 今日までに使った分と、先の日付で記録した予定を分ける（平均に予定を混ぜない）
  const today = toDateString(now);
  const spentToDate = bs.hasBudget ? 0 : statsFor(store.transactions.filter((t) => t.date <= today), store.categories, period).variableTotal;
  const planned = stats.variableTotal - spentToDate;
  const digits = String(Math.abs(shown)).length;
  const totalText = yen(Math.abs(shown)).replace(/^¥/, '');
  root.appendChild(
    h('div', { class: 'hero' + (bs.hasBudget && bs.remaining < 0 ? ' over' : '') },
      artworkElement('ember', now.getFullYear() * 100 + now.getMonth() + 1),
      h('div', { class: 'label' }, bs.hasBudget ? (bs.remaining >= 0 ? 'Left to spend / あと使える' : 'Over budget / 予算超過') : 'Variable spend / 変動費'),
      h('div', { class: 'big' + (digits >= 7 ? ' xl' : digits >= 6 ? ' l' : ''), 'data-testid': bs.hasBudget ? 'remaining' : 'variable-total', 'aria-label': yen(shown) },
        h('span', { class: 'yen' }, shown < 0 ? '−¥' : '¥'), totalText),
      bs.hasBudget
        ? h('div', { class: 'sub' },
            h('span', null, 'PER DAY', h('b', { 'data-testid': 'per-day-left' }, yen(bs.perDayLeft))),
            h('span', null, 'SPENT', h('b', { 'data-testid': 'variable-total' }, yen(stats.variableTotal))),
            h('span', null, 'BUDGET', h('b', null, yen(bs.totalBudget))),
          )
        : h('div', { class: 'sub' },
            h('span', null, '1日平均（実績）', h('b', { 'data-testid': 'avg-so-far' }, yen(perDaySoFar(spentToDate, period)))),
            planned > 0 ? h('span', null, '先の予定', h('b', { 'data-testid': 'planned-spend' }, yen(planned))) : null,
            h('span', null, 'INCOME', h('b', { 'data-testid': 'income-total', class: 'is-income' }, `+${yen(stats.incomeTotal)}`)),
          ),
      h('div', { class: 'progress', 'aria-hidden': 'true' }, h('i', { style: `width:${Math.round((elapsed / period.totalDays) * 100)}%` })),
      h('div', { class: 'progress-legend' },
        h('span', null, `Day ${elapsed} / ${period.totalDays}`),
        h('span', null, `残り ${period.daysLeft} 日`),
      ),
    ),
  );

  root.appendChild(
    h('div', { class: 'fab-wrap' },
      h('a', { class: 'btn primary big', href: '#/add', 'data-testid': 'go-add', style: 'text-decoration:none' }, icon('add'), '記録する'),
    ),
  );

  // 前は予算を決めていたのに、今の期間の予算がまだ: 収入と固定費から、1 日に使っていい額だけでも出す
  if (!bs.hasBudget && store.budgets.length > 0) {
    const rep = store.monthlyReport(now);
    const plan = rep && rep.next.start === period.start ? rep.plan : null;
    const left = plan && plan.income > 0 ? plan.available - stats.variableTotal : null;
    root.appendChild(h('a', { class: 'banner' + (left !== null && left < 0 ? ' warn' : ''), href: plan ? '#/report' : '#/budget', 'data-testid': 'no-budget', style: 'display:block;text-decoration:none;margin-top:12px' },
      h('b', null, left === null ? '今の期間の予算がまだありません' : `1日に使っていい額は ${yen(Math.max(0, Math.floor(left / period.daysLeft)))}`),
      h('div', { class: 'small' }, left === null ? '予算を決めると、あと使える額と 1 日あたりの額が出ます。'
        : `収入から固定費を引いた ${yen(plan!.available)} に対して、予定も含めて ${yen(stats.variableTotal)} を記録済み（${left < 0 ? `${yen(-left)} 超過` : `残り ${yen(left)}`}）。今の期間の予算がまだないので、案を見て決めましょう。`)));
  }

  // 今日の気づき（その人の記録から、今日・昨日のこと）
  const daily = renderDailyAdviceList(store, 'home-daily');
  if (daily) {
    root.appendChild(h('h2', null, '今日の気づき / Today'));
    root.appendChild(daily);
  }

  // 貯金の目標と、節約のチャレンジ
  if (store.visibleGoals.length > 0 || store.activeChallenges.length > 0) {
    root.appendChild(h('div', { class: 'row', style: 'margin-top:28px' }, h('h2', { class: 'grow', style: 'margin:0' }, '目標 / Goals'), h('a', { class: 'btn sm', href: '#/goals', style: 'text-decoration:none;margin-left:10px' }, '見る')));
    const wrap = h('div', { style: 'margin-top:10px' });
    for (const g of store.visibleGoals) wrap.appendChild(goalCard(ctx, g, 'home-goal', `#/goals?id=${g.id}`));
    if (store.activeChallenges.length > 0) {
      const card = h('a', { class: 'card tight row-link', href: '#/goals', 'data-testid': 'home-challenges', style: 'display:block' });
      for (const c of store.activeChallenges) {
        const s = challengeStatus(c, store.transactions, period);
        card.appendChild(h('div', { class: 'list-item', style: 'min-height:44px;padding:10px 0' },
          h('span', { class: 'grow' }, c.name),
          h('span', { class: 'mono' + (s.over ? ' over' : s.reached ? ' reached' : '') }, `${formatChallenge(s, c.kind)}${s.over ? ' 超過' : s.reached ? ' 上限' : ''}`)));
      }
      wrap.appendChild(card);
    }
    root.appendChild(wrap);
  }
  // 月終わり: ふり返りと来月の見通しができたら知らせる（期間の最終日〜次の期間の 7 日目、開くまで）
  const report = store.reportToAnnounce(now);
  if (report) {
    root.appendChild(h('a', { class: 'banner', href: '#/report', 'data-testid': 'report-banner', style: 'display:block;text-decoration:none;margin-top:12px' },
      h('b', null, `${report.period.label}のふり返りと来月の見通しができました`),
      h('div', { class: 'small' }, `あなたの記録から、アドバイス ${report.tips.length} 件と来月の予算の案を作りました。`)));
  }

  // 今の期間に入るはずの固定費がまだ記録されていなければ確認する（登録が遅れた・開始月を今月にした など）
  const missing = store.missingRecurring(now);
  if (missing.length > 0) {
    const md = (d: string) => `${Number(d.slice(5, 7))}/${Number(d.slice(8, 10))}`;
    const box = h('div', { class: 'banner warn', 'data-testid': 'missing-recurring', style: 'margin-top:12px' },
      h('b', null, `今の期間に入っていない固定費が ${missing.length} 件あります`),
      h('div', { class: 'small' }, 'この期間に払う（受け取る）ものにチェックを入れて「記録する」を押すと、予定の日付で記録して見込みに入れます。チェックを外したものは今回はなしにします。'));
    // カテゴリ（サブスクなど）ごとにまとめて、内訳を 1 つずつ選べるようにする
    const checks: { m: (typeof missing)[number]; input: HTMLInputElement }[] = [];
    const groups = new Map<string, typeof missing>();
    for (const m of missing) {
      const cat = categoryById(store.categories, m.rule.category_id);
      const name = (cat?.parent_id ? categoryById(store.categories, cat.parent_id) : cat)?.name ?? 'その他';
      groups.set(name, [...(groups.get(name) ?? []), m]);
    }
    const totalEl = h('span', { class: 'mono', 'data-testid': 'missing-total' });
    const updateTotal = () => {
      const sum = checks.filter((c) => c.input.checked).reduce((a, c) => a + (c.m.rule.type === 'income' ? 0 : c.m.rule.amount), 0);
      totalEl.textContent = `選んだ支出 ${yen(sum)}`;
    };
    for (const [name, items] of groups) {
      if (groups.size > 1 || items.length > 1) box.appendChild(h('div', { class: 'small', style: 'margin-top:10px;font-weight:700' }, `${name}${items.length > 1 ? `（${items.length} 件）` : ''}`));
      for (const m of items) {
        const input = h('input', { type: 'checkbox', class: 'toggle', checked: true, 'data-testid': `missing-check-${m.rule.name}`, onChange: updateTotal }) as HTMLInputElement;
        checks.push({ m, input });
        box.appendChild(h('label', { class: 'row', style: 'gap:8px;margin-top:6px;align-items:center', 'data-testid': `missing-${m.rule.name}` },
          h('span', { class: 'grow' }, `${m.rule.name} ${m.rule.type === 'income' ? '+' : ''}${yen(m.rule.amount)}（${md(m.date)}）`),
          input,
        ));
      }
    }
    updateTotal();
    box.appendChild(h('div', { class: 'row', style: 'gap:8px;margin-top:10px;align-items:center' },
      h('span', { class: 'grow' }, totalEl),
      h('button', { class: 'btn sm primary', type: 'button', 'data-testid': 'missing-add', onClick: async () => {
        const picked = checks.filter((c) => c.input.checked);
        // 先に「なし」を記録してから記録する（記録のたびに画面が描き直されるため）
        for (const c of checks) if (!c.input.checked) await store.skipMissingRecurring(c.m.rule.id, c.m.month);
        for (const c of picked) await store.confirmMissingRecurring(c.m.rule.id, c.m.month);
        toast(picked.length > 0 ? `${picked.map((c) => c.m.rule.name).join('・')} を予定として記録しました` : '今回はなしにしました');
      } }, '記録する'),
      h('button', { class: 'btn sm', type: 'button', 'data-testid': 'missing-skip', onClick: async () => {
        for (const c of checks) await store.skipMissingRecurring(c.m.rule.id, c.m.month);
      } }, '全部なし'),
    ));
    root.appendChild(box);
  }

  // 目標への入金の予定の月になったら案内
  for (const due of store.dueGoalExtras()) {
    root.appendChild(h('div', { class: 'banner', 'data-testid': 'goal-extra-due', style: 'margin-top:12px' },
      h('b', null, `${monthLabel(due.month)}は ${goalLabel(due.goal)} に ${yen(due.amount)} を入れる予定です`),
      h('div', { class: 'row', style: 'gap:8px;margin-top:8px' },
        h('button', { class: 'btn sm primary', type: 'button', 'data-testid': 'goal-extra-done', onClick: async () => {
          await store.completeGoalExtra(due.goal.id, due.month);
          toast(`${goalLabel(due.goal)}に ${yen(due.amount)} を入金として記録しました`);
        } }, '入金した'),
        h('a', { class: 'btn sm', href: `#/goals?id=${due.goal.id}`, style: 'text-decoration:none' }, '予定を変える'),
      ),
    ));
  }

  // 予算（大分類ごとの残り）
  if (bs.hasBudget) {
    root.appendChild(h('div', { class: 'row', style: 'margin-top:28px' }, h('h2', { class: 'grow', style: 'margin:0' }, '予算 / Budget'), h('a', { class: 'btn sm', href: '#/budget', style: 'text-decoration:none;margin-left:10px' }, '変更')));
    const card = h('div', { class: 'card tight budget-lines', 'data-testid': 'budget-lines', style: 'margin-top:10px' });
    for (const l of bs.lines) {
      // 予算のない大分類は予算 0 円として、使った分をマイナスで出す（全体の「あと使える」からも引いている）
      const over = l.remaining < 0;
      card.appendChild(h('div', { class: 'list-item' },
        h('div', { class: 'row' },
          h('span', { class: 'grow', style: 'font-weight:700' }, l.name),
          h('span', { class: 'amount' + (over ? ' neg' : ''), style: 'font-size:18px', 'data-testid': `budget-left-${l.name}` }, over ? `−${yen(-l.remaining)}` : yen(l.remaining)),
        ),
        l.budget > 0 ? h('div', { class: 'bar' + (over || l.ratio >= 0.8 ? ' over' : '') }, h('i', { style: `width:${Math.min(100, Math.round(l.ratio * 100))}%` })) : null,
        h('div', { class: 'recent-meta' }, l.budget > 0 ? `${yen(l.spent)} / ${yen(l.budget)} · ${Math.round(l.ratio * 100)}%${over ? ' · 超過' : ' · 残り'}` : '予算なし · 全体の残りから引いています'),
      ));
    }
    root.appendChild(card);
  } else if (store.budgets.length === 0) {
    root.appendChild(h('a', { class: 'banner', href: '#/budget', 'data-testid': 'budget-hint', style: 'display:block;text-decoration:none;margin-top:16px' },
      h('b', null, '予算を決める'), h('div', { class: 'small' }, '大分類ごとに予算を決めると、ここに「今月あといくら使えるか」が出ます。'),
    ));
  }

  // 今月の気づき（改善アドバイス F23）。上位だけ
  const adv = renderAdviceList(store, { max: HOME_ADVICE_COUNT, testid: 'home-advice' });
  if (adv) {
    root.appendChild(h('h2', null, '今月の気づき / Insights'));
    root.appendChild(adv);
  }

  // 一括返済の予定の月になったら案内（返したら記録と残高をまとめて更新）
  for (const due of store.dueLumps()) {
    root.appendChild(h('div', { class: 'banner', 'data-testid': 'lump-due', style: 'margin-top:16px' },
      h('b', null, `${monthLabel(due.month)}は ${due.debt.name} に ${yen(due.amount)} を一括返済する予定です`),
      h('div', { class: 'small' }, 'カード会社のアプリなどで返済したら「返した」を押してください。返済の記録を足し、残高をその分減らします。'),
      h('div', { class: 'row', style: 'gap:8px;margin-top:8px' },
        h('button', { class: 'btn sm primary', type: 'button', 'data-testid': 'lump-done', onClick: async () => {
          if (!confirm(`${due.debt.name} に ${yen(due.amount)} 返しましたか？`)) return;
          await store.completeLump(due.debt.id, due.month);
          const d = store.activeDebts.find((x) => x.id === due.debt.id);
          toast(`返済を記録し、${due.debt.name} の残高を ${yen(d?.balance ?? 0)} にしました。明細の残高と違えば直してください`, { durationMs: 7000 });
        } }, '返した'),
        h('a', { class: 'btn sm', href: `#/debts?id=${due.debt.id}`, style: 'text-decoration:none' }, '予定を変える'),
      ),
    ));
  }

  // 日別
  root.appendChild(h('h2', null, '日別 / Daily'));
  root.appendChild(renderDaily(ctx, period));

  // 内訳
  const breakdown = h('div', { class: 'card tight', 'data-testid': 'breakdown' });
  if (stats.variableBreakdown.length === 0) {
    breakdown.appendChild(h('div', { class: 'list-item muted' }, 'まだ記録がありません。下の「記録する」から始めましょう。'));
  } else {
    const max = stats.variableBreakdown[0]!.amount || 1;
    stats.variableBreakdown.forEach((b, i) => {
      breakdown.appendChild(
        h('div', { class: 'list-item', 'data-testid': 'breakdown-row', style: 'align-items:flex-start' },
          h('span', { class: 'rank' }, String(i + 1).padStart(2, '0')),
          h('div', { class: 'grow' },
            h('div', { class: 'row' },
              h('span', { class: 'grow breakdown-name' }, b.name, h('span', { class: 'breakdown-meta' }, `${b.parentName} ・ ${b.count} 件`)),
              h('span', { class: 'amount' }, yen(b.amount)),
            ),
            h('div', { class: 'bar' }, h('i', { style: `width:${Math.max(3, Math.round((b.amount / max) * 100))}%` })),
          ),
        ),
      );
    });
  }
  root.appendChild(h('h2', null, '内訳 / Breakdown'));
  root.appendChild(breakdown);

  if (stats.fixedTotal > 0) {
    root.appendChild(
      h('div', { class: 'card row' }, h('span', { class: 'grow' }, '固定費・光熱費など'), h('span', { class: 'amount' }, yen(stats.fixedTotal))),
    );
  }

  // リボ・分割の残高（F08）。登録がある場合だけ
  const debtCard = renderDebtCard(store, 'home-debt');
  if (debtCard) {
    root.appendChild(h('h2', null, '返済 / Debt'));
    root.appendChild(debtCard);
  }

  // 最近の記録（直近 8 件）。間違えたらここで消せる
  // 最近の記録: 入力した順。まだ来ていない日付の自動記録（固定費の予定）は履歴でだけ見せる
  const todayStr = toDateString(new Date());
  const recent = store.liveTransactions
    .filter((t) => t.date >= period.start && t.date <= todayStr)
    .sort((a, b) => b.created_at.localeCompare(a.created_at) || b.date.localeCompare(a.date))
    .slice(0, 8);
  if (recent.length > 0) {
    root.appendChild(h('h2', null, '最近 / Recent'));
    const list = h('div', { class: 'card tight', 'data-testid': 'recent' });
    for (const t of recent) {
      const cat = categoryById(store.categories, t.category_id);
      const pm = store.paymentMethods.find((p) => p.id === t.payment_method_id);
      list.appendChild(
        h('div', { class: 'list-item', 'data-testid': 'recent-row' },
          h('a', { class: 'grow row-link', href: `#/edit?id=${t.id}`, 'data-testid': 'edit-link', 'aria-label': `${cat?.name ?? '記録'} ${yen(t.amount)} を修正` },
            h('div', null, cat?.name ?? '未分類', t.memo ? h('span', { class: 'muted small' }, ` ${t.memo}`) : null),
            h('div', { class: 'recent-meta' }, `${t.date.slice(5).replace('-', '/')}${pm ? ' · ' + pm.name : ''}`),
          ),
          h('span', { class: 'amount' + (t.type === 'income' ? ' is-income' : '') }, t.type === 'income' ? `+${yen(t.amount)}` : yen(t.amount)),
          h('a', { class: 'btn icon-btn', href: `#/add?copy=${t.id}`, 'data-testid': 'recent-copy', 'aria-label': `${cat?.name ?? '記録'} ${yen(t.amount)} をコピーして記録`, title: 'コピー' }, icon('copy')),
          h('button', {
            class: 'btn danger icon-btn', type: 'button', 'aria-label': '削除', title: '削除',
            onClick: async () => {
              await store.deleteTransaction(t.id);
              toast(`${cat?.name ?? '記録'} ${yen(t.amount)} を削除しました`, {
                actionLabel: '元に戻す',
                onAction: () => void store.restoreTransaction(t.id),
              });
            },
          }, icon('trash')),
        ),
      );
    }
    root.appendChild(list);
  }

  // 同期・ログイン状態
  const sync = ctx.syncer.getState();
  if (sync.status === 'signed_out' || sync.status === 'unconfigured') {
    root.appendChild(
      h('div', { class: 'banner', 'data-testid': 'login-banner' },
        'いまは iPhone の中だけに保存しています。',
        h('a', { href: '#/login' }, 'ログイン'),
        'すると自動でバックアップされ、機種変更しても引き継げます。',
      ),
    );
  } else {
    root.appendChild(h('div', { class: 'muted small', 'data-testid': 'sync-status' }, syncStatusText(sync)));
  }

  // ホーム画面に追加の案内（iPhone の Safari で開いているときだけ）
  if (isIOS() && !isStandalone() && !localStorage.getItem(INSTALL_DISMISSED_KEY)) {
    const hint = h('div', { class: 'banner', 'data-testid': 'install-hint' },
      h('div', null, h('b', null, 'ホーム画面に追加すると、アプリのようにすぐ開けます。')),
      h('ol', { class: 'steps small' }, INSTALL_STEPS.map((s) => h('li', null, s))),
      h('button', { class: 'btn sm', type: 'button', onClick: () => { localStorage.setItem(INSTALL_DISMISSED_KEY, '1'); hint.remove(); } }, 'あとで'),
    );
    root.appendChild(hint);
  }

  return root;
}

function renderDaily(ctx: AppContext, period: ReturnType<typeof periodFor>): HTMLElement {
  const { store } = ctx;
  const today = toDateString(new Date());
  const days = dailyTotals(store.transactions, store.categories, period);
  if (!selectedDay || !days.some((d) => d.date === selectedDay) || selectedDay > today) {
    selectedDay = days.some((d) => d.date === today) ? today : days[days.length - 1]?.date ?? null;
  }
  const card = h('div', { class: 'card daily-card', 'data-testid': 'daily' });
  const chartHost = h('div');
  const readout = h('div');
  card.append(chartHost, readout);

  const variableIds = new Set(store.categories.filter((c) => c.kind === 'variable').map((c) => c.id));
  const draw = () => {
    chartHost.replaceChildren(renderDailyChart({ days, today, selected: selectedDay, onSelect: (d) => { selectedDay = d; draw(); } }));
    const d = days.find((x) => x.date === selectedDay);
    if (!d) { readout.replaceChildren(); return; }
    const dt = new Date(Number(d.date.slice(0, 4)), Number(d.date.slice(5, 7)) - 1, Number(d.date.slice(8)));
    const items = store.liveTransactions
      .filter((t) => t.date === d.date && t.type === 'expense' && (t.category_id === null || variableIds.has(t.category_id)))
      .sort((a, b) => b.amount - a.amount);
    readout.replaceChildren(
      h('div', { class: 'day-readout', 'data-testid': 'day-readout' },
        h('span', { class: 'when' }, `${d.date.slice(5).replace('-', '/')} ${WEEK[dt.getDay()]}${d.date === today ? ' · 今日' : ''}`),
        h('span', { class: 'amt', 'data-testid': 'day-total' }, yen(d.amount)),
      ),
      items.length === 0
        ? h('div', { class: 'muted small', style: 'padding:6px 0 2px' }, 'この日の変動費の記録はありません。')
        : h('div', { class: 'day-items' }, items.map((t) =>
            h('a', { class: 'list-item row-link', href: `#/edit?id=${t.id}`, 'data-testid': 'day-item' },
              h('span', { class: 'grow' }, categoryById(store.categories, t.category_id)?.name ?? '未分類', t.memo ? h('span', { class: 'muted small' }, ` ${t.memo}`) : null),
              h('span', { class: 'amount', style: 'font-size:18px' }, yen(t.amount)),
              icon('chevron'),
            ))),
    );
  };
  draw();

  // 表で見る（グラフの代わりに数字で確認できるように）
  const rows = days.filter((d) => d.amount > 0).reverse();
  if (rows.length > 0) {
    card.appendChild(h('details', { class: 'day-table', 'data-testid': 'day-table' },
      h('summary', null, '一覧で見る / Table'),
      rows.map((d) => h('div', { class: 'list-item', style: 'padding:8px 0;min-height:36px' },
        h('span', { class: 'mono grow', style: 'color:var(--ink-2)' }, d.date.slice(5).replace('-', '/')),
        h('span', { class: 'muted small', style: 'margin-right:12px' }, `${d.count} 件`),
        h('span', { class: 'amount', style: 'font-size:17px' }, yen(d.amount)),
      )),
    ));
  }
  return card;
}
