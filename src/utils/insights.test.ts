import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildCalendarEvents,
  buildMonthlyChart,
  chartScale,
  comparePeriodDelta,
  formatReportCsv,
  inPeriod,
  isIncompletePeriod,
  periodLabel,
  previousPeriod,
  reportMonths,
  summarizeBusiness,
  summarizeDebtAging,
  summarizeProperties,
  summarizePropertiesForPeriod,
  UNDATED,
} from './insights.ts';
import type { CashTransaction, Contract, Invoice, Room } from '../types.ts';

test('buildMonthlyChart: 5 kỳ gần nhất, qua năm, kỳ không có giao dịch = 0', () => {
  const tx = [
    { isoDate: '2027-01-05', type: 'income', amount: 3000000 },
    { isoDate: '2027-01-09', type: 'expense', amount: 500000 },
    { isoDate: '2026-12-31', type: 'income', amount: 1000000 },
    { isoDate: '2026-08-01', type: 'income', amount: 9 },
  ] as CashTransaction[];
  const chart = buildMonthlyChart(tx, '2027-01');
  assert.deepEqual(chart.map((c) => c.month), ['T9/2026', 'T10/2026', 'T11/2026', 'T12/2026', 'T1/2027']);
  assert.deepEqual(chart[4], { month: 'T1/2027', income: 3000000, expense: 500000, profit: 2500000 });
  assert.equal(chart[3].income, 1000000);
  assert.equal(chart[0].income, 0);
});

test('buildCalendarEvents: ghi số, hạn thu gom theo ngày, hợp đồng sắp hết hạn, phòng sửa; xếp theo ngày', () => {
  const rooms = [
    { id: 'r1', code: 'P101', status: 'occupied' },
    { id: 'r2', code: 'P102', status: 'occupied' },
    { id: 'r3', code: 'P103', status: 'maintenance', notes: 'Thay ống nước' },
  ] as Room[];
  const invoices = [
    { roomCode: 'P101', billingMonth: '2026-10', status: 'unpaid', totalAmount: 3000000, paidAmount: 1000000, dueDate: '10/10/2026' },
    { roomCode: 'P102', billingMonth: '2026-09', status: 'unpaid', totalAmount: 5, paidAmount: 0, dueDate: '10/09/2026' },
  ] as Invoice[];
  const contracts = [
    { id: 'c1', code: 'HD-1', roomCode: 'P101', tenantName: 'An', status: 'active', endDate: '15/11/2026' },
    { id: 'c2', code: 'HD-2', roomCode: 'P102', tenantName: 'Bình', status: 'active', endDate: '15/06/2027' },
  ] as Contract[];
  const ev = buildCalendarEvents({ today: '11/10/2026', curMonth: '2026-10', rooms, invoices, contracts });
  assert.deepEqual(ev.map((e) => e.type), ['meter', 'due', 'maintenance', 'contract']);
  assert.match(ev[0].subtitle, /1\/2 phòng đã lập hóa đơn · còn P102/);
  assert.match(ev[1].subtitle, /2\.000\.000/);
  assert.equal(ev[3].title, 'Hết hạn hợp đồng HD-1 (Phòng P101)');
  assert.match(ev[3].subtitle, /Còn 35 ngày/);
});

test('summarizeProperties: mỗi khu đếm phòng, đã thu trong kỳ, còn nợ (bỏ nháp)', () => {
  const rows = summarizeProperties({
    properties: [{ id: 'a', name: 'Khu A' }, { id: 'b', name: 'Khu B' }] as never,
    rooms: [
      { propertyId: 'a', status: 'occupied' },
      { propertyId: 'a', status: 'vacant' },
      { propertyId: 'b', status: 'maintenance' },
    ] as Room[],
    invoices: [
      { propertyId: 'a', status: 'unpaid', billingMonth: '2026-10', totalAmount: 3000000, paidAmount: 500000 },
      { propertyId: 'a', status: 'unpaid', billingMonth: '2026-11', totalAmount: 5, paidAmount: 0 },
      { propertyId: 'a', status: 'draft', totalAmount: 9, paidAmount: 0 },
      { propertyId: 'b', status: 'paid', totalAmount: 1, paidAmount: 1 },
    ] as Invoice[],
    transactions: [
      { propertyId: 'a', type: 'income', isoDate: '2026-10-03', amount: 500000 },
      { propertyId: 'a', type: 'income', isoDate: '2026-09-30', amount: 7 },
      { propertyId: 'a', type: 'expense', isoDate: '2026-10-03', amount: 8 },
    ] as CashTransaction[],
    curMonth: '2026-10',
  });
  assert.deepEqual(rows[0], { id: 'a', name: 'Khu A', rooms: 2, occupied: 1, vacant: 1, collected: 500000, debt: 2500000 });
  assert.deepEqual(rows[1], { id: 'b', name: 'Khu B', rooms: 1, occupied: 0, vacant: 0, collected: 0, debt: 0 });
});

const tx = (isoDate: string, type: string, category: string, amount: number) =>
  ({ isoDate, date: '', type, category, amount }) as CashTransaction;

test('summarizeBusiness: nhận rồi hoàn cọc không làm lãi hay lỗ, cọc trừ nợ là doanh thu ngày trả phòng', () => {
  const ledger = [
    tx('2026-07-01', 'income', 'Thu tiền cọc', 5000000),
    tx('2026-07-10', 'income', 'Thu tiền hóa đơn', 3000000),
    tx('2026-07-12', 'expense', 'Vệ sinh', 200000),
    tx('2026-10-05', 'expense', 'Hoàn tiền cọc', 4100000),
  ];
  const contracts = [
    { status: 'terminated', moveOutDate: '30/09/2026', depositAmount: 5000000, depositDeducted: 900000 },
    { status: 'active', depositDeducted: 777 },
    { status: 'terminated', moveOutDate: '01/09/2026' },
  ] as Contract[];

  const all = summarizeBusiness(ledger, contracts, 'all');
  assert.equal(all.revenue, 3900000);
  assert.equal(all.expense, 200000);
  assert.equal(all.profit, 3700000);
  assert.deepEqual(all.expenseByCategory, [['Vệ sinh', 200000]]);
  // Cọc nhận = cọc giữ lại + cọc hoàn: mọi đồng cọc đều có chỗ
  assert.equal(all.depositReceived, all.depositKept + all.depositRefunded);

  assert.equal(summarizeBusiness(ledger, contracts, '2026-07').profit, 2800000);
  assert.equal(summarizeBusiness(ledger, contracts, '2026-09').profit, 900000);
  assert.equal(summarizeBusiness(ledger, contracts, '2026-10').profit, 0);
  assert.equal(summarizeBusiness(ledger, contracts, '2026-Q3').profit, 3700000);
  assert.equal(buildMonthlyChart(ledger, '2026-10', 5, contracts)[3].profit, 900000);
});

test('inPeriod + reportMonths: các tháng cộng lại bằng quý, các quý bằng năm; sổ thiếu isoDate vẫn tính', () => {
  assert.equal(inPeriod('2026-03-31', '2026-Q1'), true);
  assert.equal(inPeriod('2026-04-01', '2026-Q1'), false);
  assert.equal(inPeriod('2025-02-01', '2026-Q1'), false);
  assert.equal(inPeriod('2026-12', '2026-Q4'), true);
  assert.equal(inPeriod('', '2026'), false);

  const ledger = Array.from({ length: 24 }, (_, i) =>
    tx(`${2025 + Math.floor(i / 12)}-${String((i % 12) + 1).padStart(2, '0')}-28`, 'income', 'Thu tiền hóa đơn', 2 ** i)
  );
  const total = (p: string) => summarizeBusiness(ledger, [], p).revenue;
  const months = reportMonths(ledger, [], [], '2026-12');
  assert.equal(months.length, 24);
  assert.equal(months[0], '2026-12');
  for (const y of ['2025', '2026']) {
    const inYear = months.filter((m) => m.startsWith(y));
    assert.equal(inYear.reduce((s, m) => s + total(m), 0), total(y));
    assert.equal([1, 2, 3, 4].reduce((s, q) => s + total(`${y}-Q${q}`), 0), total(y));
  }
  assert.equal(total('2025') + total('2026'), total('all'));

  const noIso = { date: '05/08/2026', type: 'income', category: 'Thu tiền hóa đơn', amount: 9 } as CashTransaction;
  assert.equal(summarizeBusiness([noIso], [], '2026-08').revenue, 9);
  assert.deepEqual(reportMonths([noIso], [], [{ billingMonth: '2026-11', status: 'draft' }] as Invoice[], '2026-10'), ['2026-10', '2026-08']);
});

test('periodLabel: tên kỳ', () => {
  assert.deepEqual(['all', '2026', '2026-Q3', '2026-09'].map(periodLabel), ['Toàn bộ thời gian', 'Năm 2026', 'Quý 3/2026', 'Tháng 9/2026']);
});

test('khoản thiếu ngày trả phòng nằm ở kỳ "Không rõ ngày", tổng các dòng CSV luôn bằng "all"', () => {
  const ledger = [
    tx('2026-10-05', 'income', 'Thu tiền hóa đơn', 3000000),
    tx('2026-13-05', 'income', 'Thu tiền hóa đơn', 40000),
    tx('', 'expense', 'Vệ sinh', 1000),
  ];
  const contracts = [{ status: 'terminated', moveOutDate: '', depositDeducted: 1500000 }] as Contract[];
  const periods = reportMonths(ledger, contracts, [], '2026-10');
  assert.deepEqual(periods, ['2026-10', UNDATED]);
  const profit = (p: string) => summarizeBusiness(ledger, contracts, p).profit;
  assert.equal(profit('2026-10'), 3000000);
  assert.equal(profit('2026'), 3000000);
  assert.equal(profit(UNDATED), 1539000);
  assert.equal(periods.reduce((s, p) => s + profit(p), 0), profit('all'));
  assert.equal(periodLabel(UNDATED), 'Không rõ ngày');
});

test('chartScale: mọi điểm nằm trong khung kể cả tháng lỗ, mốc 0 nằm ở đáy khi không lỗ', () => {
  const at = (income: number, expense: number) => ({ income, expense, profit: income - expense });
  for (const chart of [[at(0, 10000000)], [at(29000000, 1), at(1, 30000000)], [at(5, 0)], [at(0, 0)]]) {
    const { y, ticks } = chartScale(chart, 170, 140);
    for (const v of [...ticks, 0, ...chart.flatMap((d) => [d.income, d.expense, d.profit])]) {
      assert.ok(y(v) >= 30 - 1e-6 && y(v) <= 170 + 1e-6, `${v} -> ${y(v)}`);
    }
  }
  assert.equal(chartScale([at(5, 0)], 170, 140).y(0), 170);
  assert.equal(chartScale([at(0, 10)], 170, 140).y(0), 100);
});

test('summarizeProperties: loại Thu tiền cọc khỏi collected và đọc được giao dịch thiếu isoDate', () => {
  const rows = summarizeProperties({
    properties: [{ id: 'a', name: 'Khu A' }] as never,
    rooms: [{ propertyId: 'a', status: 'occupied' }] as Room[],
    invoices: [] as Invoice[],
    transactions: [
      { propertyId: 'a', type: 'income', category: 'Thu tiền cọc', isoDate: '2026-10-01', date: '01/10/2026', amount: 5000000 },
      { propertyId: 'a', type: 'income', category: 'Thu tiền hóa đơn', isoDate: '2026-10-03', date: '03/10/2026', amount: 2500000 },
      { propertyId: 'a', type: 'income', category: 'Thu tiền hóa đơn', isoDate: '', date: '05/10/2026', amount: 500000 },
    ] as CashTransaction[],
    curMonth: '2026-10',
  });
  assert.equal(rows[0].collected, 3000000);
});

test('previousPeriod: lùi đúng qua ranh giới năm và trả null với all / UNDATED', () => {
  assert.equal(previousPeriod('2026-01'), '2025-12');
  assert.equal(previousPeriod('2026-10'), '2026-09');
  assert.equal(previousPeriod('2026-Q1'), '2025-Q4');
  assert.equal(previousPeriod('2026-Q3'), '2026-Q2');
  assert.equal(previousPeriod('2026'), '2025');
  assert.equal(previousPeriod('all'), null);
  assert.equal(previousPeriod(UNDATED), null);
  assert.equal(isIncompletePeriod('2026-10', '2026-10'), true);
  assert.equal(isIncompletePeriod('2026-Q4', '2026-10'), true);
  assert.equal(isIncompletePeriod('2026', '2026-10'), true);
  assert.equal(isIncompletePeriod('2026-09', '2026-10'), false);
  assert.equal(isIncompletePeriod('2026-Q3', '2026-10'), false);
  assert.equal(isIncompletePeriod('2025', '2026-10'), false);
  assert.equal(isIncompletePeriod('all', '2026-10'), false);
  assert.equal(isIncompletePeriod(UNDATED, '2026-10'), false);
});

test('comparePeriodDelta: xử lý kỳ trước 0 và lợi nhuận âm sang dương đúng dấu', () => {
  assert.deepEqual(comparePeriodDelta(12000000, 10000000), { delta: 2000000, pct: 0.2, direction: 'up' });
  assert.deepEqual(comparePeriodDelta(8000000, 10000000), { delta: -2000000, pct: -0.2, direction: 'down' });
  assert.deepEqual(comparePeriodDelta(500, 500), { delta: 0, pct: 0, direction: 'flat' });
  assert.deepEqual(comparePeriodDelta(500000, 0), { delta: 500000, pct: null, direction: 'up' });
  assert.deepEqual(comparePeriodDelta(500000, -1000000), { delta: 1500000, pct: 1.5, direction: 'up' });
});

test('summarizeDebtAging: phân đúng 4 nhóm tuổi nợ, bỏ nháp/đã thu/kỳ khác', () => {
  const invs = [
    { roomCode: 'P101', billingMonth: '2026-10', status: 'unpaid', totalAmount: 3000000, paidAmount: 0, dueDate: '15/10/2026' },
    { roomCode: 'P102', billingMonth: '2026-10', status: 'partial', totalAmount: 2000000, paidAmount: 500000, dueDate: '08/10/2026' },
    { roomCode: 'P103', billingMonth: '2026-10', status: 'unpaid', totalAmount: 1000000, paidAmount: 0, dueDate: '25/09/2026' },
    { roomCode: 'P104', billingMonth: '2026-10', status: 'unpaid', totalAmount: 4000000, paidAmount: 0, dueDate: '01/09/2026' },
    { roomCode: 'P104', billingMonth: '2026-10', status: 'unpaid', totalAmount: 1000000, paidAmount: 0, dueDate: '05/09/2026' },
    { roomCode: 'P105', billingMonth: '2026-10', status: 'draft', totalAmount: 9999999, paidAmount: 0, dueDate: '01/09/2026' },
    { roomCode: 'P106', billingMonth: '2026-10', status: 'paid', totalAmount: 3000000, paidAmount: 3000000, dueDate: '01/09/2026' },
    { roomCode: 'P107', billingMonth: '2026-09', status: 'unpaid', totalAmount: 2000000, paidAmount: 0, dueDate: '05/09/2026' },
  ] as Invoice[];
  const res = summarizeDebtAging(invs, '11/10/2026', '2026-10');
  assert.equal(res.totalAmount, 10500000);
  assert.equal(res.totalCount, 5);
  assert.equal(res.overdueAmount, 7500000);
  assert.equal(res.overdueCount, 4);
  assert.deepEqual(res.buckets.map((b) => [b.key, b.amount, b.rooms]), [
    ['current', 3000000, ['P101']],
    ['d1_7', 1500000, ['P102']],
    ['d8_30', 1000000, ['P103']],
    ['over30', 5000000, ['P104']],
  ]);
});

test('summarizePropertiesForPeriod + formatReportCsv: P&L đa cơ sở khớp tổng và CSV chống công thức nhưng giữ số âm', () => {
  const res = summarizePropertiesForPeriod({
    properties: [{ id: 'a', name: 'Khu A' }, { id: 'b', name: 'Khu B' }] as never,
    rooms: [
      { propertyId: 'a', status: 'occupied' },
      { propertyId: 'a', status: 'vacant' },
      { propertyId: 'b', status: 'occupied' },
    ] as Room[],
    invoices: [
      { propertyId: 'a', billingMonth: '2026-10', status: 'unpaid', totalAmount: 4000000, paidAmount: 1000000 },
      { propertyId: 'b', billingMonth: '2026-10', status: 'paid', totalAmount: 3000000, paidAmount: 3000000 },
    ] as Invoice[],
    transactions: [
      { propertyId: 'a', type: 'income', category: 'Thu tiền cọc', isoDate: '2026-10-01', amount: 5000000 },
      { propertyId: 'a', type: 'income', category: 'Thu tiền hóa đơn', isoDate: '2026-10-02', amount: 1000000 },
      { propertyId: 'a', type: 'expense', category: 'Sửa chữa', isoDate: '2026-10-03', amount: 2000000 },
      { propertyId: 'b', type: 'income', category: 'Thu tiền hóa đơn', isoDate: '2026-10-05', amount: 3000000 },
    ] as CashTransaction[],
    contracts: [
      { propertyId: 'a', status: 'terminated', moveOutDate: '04/10/2026', depositDeducted: 500000 },
    ] as Contract[],
    period: '2026-10',
  });
  assert.equal(res.rows[0].revenue, 1500000);
  assert.equal(res.rows[0].profit, -500000);
  assert.equal(res.rows[0].debt, 3000000);
  assert.equal(res.rows[1].revenue, 3000000);
  assert.equal(res.rows[1].profit, 3000000);
  assert.deepEqual(res.totals, {
    rooms: 3, occupied: 2, occupancyRate: 67,
    invoiced: 7000000, revenue: 4500000, expense: 2000000, profit: 2500000, debt: 3000000,
  });

  const csv = formatReportCsv([
    ['Kỳ', 'Lợi nhuận', 'Ghi chú'],
    ['T10/2026', -1500000, '=CMD("calc")'],
    ['T11/2026', 2000000, '@SUM(1,2) "ok"'],
    ['T12/2026', 0, '-cmd()'],
  ]);
  assert.ok(csv.startsWith('\uFEFF'));
  assert.ok(csv.includes('"-1500000"'));
  assert.ok(csv.includes('"\'=CMD(""calc"")"'));
  assert.ok(csv.includes('"\'@SUM(1,2) ""ok"""'));
  assert.ok(csv.includes('"\'-cmd()"'));
});
