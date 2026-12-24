import type { CalendarEventItem, CashTransaction, Contract, Invoice, Property, Room } from '../types.ts';
import { daysBetweenVN, parseDateVN, shiftMonth, vnToIsoDate } from './format.ts';

const monthLabel = (ym: string) => `T${Number(ym.slice(5))}/${ym.slice(0, 4)}`;

const txDate = (t: CashTransaction) => t.isoDate || vnToIsoDate(t.date);

/** Kỳ gom các khoản thiếu ngày hoặc sai ngày, để tổng các kỳ luôn bằng 'all'. */
export const UNDATED = 'undated';
const hasMonth = (date: string) => /^\d{4}-(0[1-9]|1[0-2])(-|$)/.test(date);

/** Kỳ báo cáo: 'all', năm 'YYYY', quý 'YYYY-Qn', tháng 'YYYY-MM' hoặc UNDATED. `date` là 'YYYY-MM' hoặc 'YYYY-MM-DD'. */
export function inPeriod(date: string, period: string): boolean {
  if (period === 'all') return true;
  if (!hasMonth(date)) return period === UNDATED;
  const [year, quarter] = period.split('-Q');
  if (!quarter) return date.startsWith(period);
  return date.startsWith(year) && Math.ceil(Number(date.slice(5, 7)) / 3) === Number(quarter);
}

export function periodLabel(period: string): string {
  if (period === 'all') return 'Toàn bộ thời gian';
  if (period === UNDATED) return 'Không rõ ngày';
  const [year, quarter] = period.split('-Q');
  if (quarter) return `Quý ${quarter}/${year}`;
  return period.length === 4 ? `Năm ${period}` : `Tháng ${Number(period.slice(5))}/${period.slice(0, 4)}`;
}

/** Cọc giữ lại của các hợp đồng đã trả phòng, tính vào ngày trả phòng. */
const keptDeposits = (contracts: Contract[]) =>
  contracts
    .filter((c) => c.status === 'terminated' && (c.depositDeducted || 0) > 0)
    .map((c) => ({ date: vnToIsoDate(c.moveOutDate || ''), amount: c.depositDeducted || 0 }));

/**
 * Kết quả kinh doanh trong kỳ. Tiền cọc là tiền giữ hộ: nhận cọc không phải doanh thu, hoàn cọc không phải chi phí.
 * Phần cọc trừ vào nợ khi trả phòng mới là doanh thu (không có bút toán thu riêng trong sổ).
 */
export function summarizeBusiness(transactions: CashTransaction[], contracts: Contract[], period: string) {
  const tx = transactions.filter((t) => inPeriod(txDate(t), period));
  const sum = (rows: { amount: number }[]) => rows.reduce((s, r) => s + r.amount, 0);
  const costs = tx.filter((t) => t.type === 'expense' && t.category !== 'Hoàn tiền cọc');
  const invoiceIncome = sum(tx.filter((t) => t.type === 'income' && t.category !== 'Thu tiền cọc'));
  const depositKept = sum(keptDeposits(contracts).filter((k) => inPeriod(k.date, period)));
  const byCategory: Record<string, number> = {};
  for (const t of costs) byCategory[t.category] = (byCategory[t.category] || 0) + t.amount;
  const revenue = invoiceIncome + depositKept;
  const expense = sum(costs);
  return {
    invoiceIncome,
    depositKept,
    revenue,
    expense,
    profit: revenue - expense,
    expenseByCategory: Object.entries(byCategory).sort((a, b) => b[1] - a[1]),
    depositReceived: sum(tx.filter((t) => t.type === 'income' && t.category === 'Thu tiền cọc')),
    depositRefunded: sum(tx.filter((t) => t.type === 'expense' && t.category === 'Hoàn tiền cọc')),
  };
}

/** Các tháng 'YYYY-MM' có phát sinh, mới nhất trước; luôn có `curMonth`. Có khoản thiếu ngày thì thêm UNDATED ở cuối. */
export function reportMonths(
  transactions: CashTransaction[],
  contracts: Contract[],
  invoices: Invoice[],
  curMonth: string
): string[] {
  const dates = [
    ...transactions.map(txDate),
    ...keptDeposits(contracts).map((k) => k.date),
    ...invoices.filter((i) => i.status !== 'draft').map((i) => i.billingMonth),
  ];
  const months = dates.filter(hasMonth).map((d) => d.slice(0, 7));
  return [...[...new Set([curMonth, ...months])].sort().reverse(), ...(dates.every(hasMonth) ? [] : [UNDATED])];
}

/** Đổi số tiền sang tung độ SVG. Có tháng lỗ thì trục mở xuống dưới 0, nên không điểm nào ra ngoài khung. */
export function chartScale(chart: { income: number; expense: number; profit: number }[], bottom: number, height: number) {
  const values = chart.flatMap((d) => [d.income, d.expense, d.profit]);
  const min = Math.min(0, ...values);
  const span = Math.max(0, ...values) - min || 1;
  return {
    y: (value: number) => bottom - ((value - min) / span) * height,
    ticks: [0, 0.25, 0.5, 0.75, 1].map((ratio) => min + ratio * span),
  };
}

/** Doanh thu / chi phí / lợi nhuận `n` kỳ gần nhất (tới `curMonth`). */
export function buildMonthlyChart(transactions: CashTransaction[], curMonth: string, n = 5, contracts: Contract[] = []) {
  return Array.from({ length: n }, (_, i) => {
    const ym = shiftMonth(curMonth, i - n + 1);
    const { revenue, expense, profit } = summarizeBusiness(transactions, contracts, ym);
    return { month: monthLabel(ym), income: revenue, expense, profit };
  });
}

/** Lịch vận hành tháng hiện tại từ dữ liệu thật: ghi số, hạn thu, hợp đồng sắp hết hạn, phòng đang sửa. */
export function buildCalendarEvents(params: {
  today: string;
  curMonth: string;
  rooms: Room[];
  invoices: Invoice[];
  contracts: Contract[];
}): CalendarEventItem[] {
  const { today, curMonth, rooms, invoices, contracts } = params;
  const [y, m] = curMonth.split('-');
  const monthYear = `${m}/${y}`;
  const fmt = (vn: string) => {
    const d = parseDateVN(vn);
    return d ? { dayOfMonth: d.getDate(), monthYear: `${String(d.getMonth() + 1).padStart(2, '0')}/${d.getFullYear()}` } : null;
  };
  const events: CalendarEventItem[] = [];

  const occupied = rooms.filter((r) => r.status === 'occupied');
  if (occupied.length > 0) {
    const billed = new Set(invoices.filter((i) => i.billingMonth === curMonth && i.status !== 'draft').map((i) => i.roomCode));
    const left = occupied.filter((r) => !billed.has(r.code)).map((r) => r.code);
    events.push({
      id: `meter-${curMonth}`,
      date: `01/${monthYear}`,
      dayOfMonth: 1,
      monthYear,
      title: 'Ghi chỉ số điện nước định kỳ (Mùng 1)',
      subtitle: left.length
        ? `${occupied.length - left.length}/${occupied.length} phòng đã lập hóa đơn · còn ${left.slice(0, 6).join(', ')}${left.length > 6 ? '…' : ''}`
        : `Đã lập hóa đơn đủ ${occupied.length} phòng`,
      type: 'meter',
      actionTab: 'invoices',
    });
  }

  const unpaidByDue = new Map<string, Invoice[]>();
  for (const inv of invoices) {
    if (inv.status === 'draft' || inv.totalAmount - inv.paidAmount <= 0 || inv.billingMonth < curMonth) continue;
    unpaidByDue.set(inv.dueDate, [...(unpaidByDue.get(inv.dueDate) || []), inv]);
  }
  for (const [due, list] of unpaidByDue) {
    const f = fmt(due);
    if (!f) continue;
    const owed = list.reduce((s, i) => s + i.totalAmount - i.paidAmount, 0);
    events.push({
      id: `due-${due}`,
      date: due,
      ...f,
      title: `Hạn thanh toán ${list.length} hóa đơn kỳ ${list[0].billingMonth.slice(5)}/${list[0].billingMonth.slice(0, 4)}`,
      subtitle: `Còn phải thu: ${owed.toLocaleString('vi-VN')} đ · Gửi nhắc Zalo kèm mã VietQR`,
      type: 'due',
      actionTab: 'invoices',
    });
  }

  for (const c of contracts) {
    if (c.status !== 'active') continue;
    const left = daysBetweenVN(today, c.endDate);
    const f = fmt(c.endDate);
    if (!f || left < 0 || left > 60) continue;
    events.push({
      id: `contract-${c.id}`,
      date: c.endDate,
      ...f,
      title: `Hết hạn hợp đồng ${c.code} (Phòng ${c.roomCode})`,
      subtitle: `Khách đại diện: ${c.tenantName} · Còn ${left} ngày`,
      type: 'contract',
      roomCode: c.roomCode,
      actionTab: 'contracts',
    });
  }

  for (const r of rooms.filter((x) => x.status === 'maintenance')) {
    const f = fmt(today)!;
    events.push({
      id: `maint-${r.id}`,
      date: today,
      ...f,
      title: `Phòng ${r.code} đang sửa chữa`,
      subtitle: r.notes || 'Ghi chi phí sửa chữa vào sổ thu chi khi xong',
      type: 'maintenance',
      roomCode: r.code,
      actionTab: 'rooms',
    });
  }

  const key = (e: CalendarEventItem) => parseDateVN(e.date)?.getTime() ?? 0;
  return events.sort((a, b) => key(a) - key(b));
}

/** P1 #5: một dòng tóm tắt cho mỗi khu (đã thu kỳ này / còn nợ tới kỳ hiện tại / phòng trống). */
export function summarizeProperties(params: {
  properties: Property[];
  rooms: Room[];
  invoices: Invoice[];
  transactions: CashTransaction[];
  curMonth: string;
}) {
  const { properties, rooms, invoices, transactions, curMonth } = params;
  return properties.map((p) => {
    const pr = rooms.filter((r) => r.propertyId === p.id);
    const occupied = pr.filter((r) => r.status === 'occupied').length;
    return {
      id: p.id,
      name: p.name,
      rooms: pr.length,
      occupied,
      vacant: pr.filter((r) => r.status === 'vacant').length,
      collected: transactions
        .filter((t) => t.propertyId === p.id && t.type === 'income' && (t.isoDate || '').startsWith(curMonth))
        .reduce((s, t) => s + t.amount, 0),
      debt: invoices
        .filter((i) => i.propertyId === p.id && i.status !== 'draft' && i.billingMonth <= curMonth)
        .reduce((s, i) => s + Math.max(0, i.totalAmount - i.paidAmount), 0),
    };
  });
}
