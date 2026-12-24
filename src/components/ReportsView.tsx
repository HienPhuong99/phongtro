import { useState } from 'react';
import {
  ArrowDownRight,
  ArrowUpRight,
  Copy,
  Download,
  LayoutGrid,
  TrendingUp,
} from 'lucide-react';
import type { CashTransaction, Contract, Invoice, Property, Room } from '../types';
import { formatVND } from '../utils/format';
import {
  chartScale,
  comparePeriodDelta,
  formatReportCsv,
  inPeriod,
  isIncompletePeriod,
  periodLabel as reportPeriodLabel,
  previousPeriod,
  reportMonths,
  summarizeBusiness,
  summarizeDebtAging,
  summarizePropertiesForPeriod,
  UNDATED,
} from '../utils/insights';

export interface ReportsViewProps {
  currentProperty: Property;
  visibleProperties: Property[];
  allRooms: Room[];
  allInvoices: Invoice[];
  allTransactions: CashTransaction[];
  allContracts: Contract[];
  propertyRooms: Room[];
  occupiedRooms: Room[];
  occupancyRate: number;
  transactions: CashTransaction[];
  contracts: Contract[];
  invoices: Invoice[];
  curMonth: string;
  today: string;
  monthlyChart: { month: string; income: number; expense: number; profit: number }[];
  reportPeriod: string;
  setReportPeriod: (period: string) => void;
  onSelectProperty: (propertyId: string) => void;
  onOpenInvoices: () => void;
  isMobilePreview: boolean;
  chartTickLabel: (value: number) => string;
  showToast: (msg: string) => void;
}

export function ReportsView(props: ReportsViewProps) {
  const {
    currentProperty,
    visibleProperties,
    allRooms,
    allInvoices,
    allTransactions,
    allContracts,
    propertyRooms,
    occupiedRooms,
    occupancyRate,
    transactions,
    contracts,
    invoices,
    curMonth,
    today,
    monthlyChart,
    reportPeriod,
    setReportPeriod,
    onSelectProperty,
    onOpenInvoices,
    isMobilePreview,
    chartTickLabel,
    showToast,
  } = props;

  const [hoveredChartIdx, setHoveredChartIdx] = useState<number | null>(null);

  const months = reportMonths(transactions, contracts, invoices, curMonth);
  const scale = chartScale(monthlyChart, 185, 155);
  const dated = months.filter((m) => m !== UNDATED);
  const years = [...new Set(dated.map((m) => m.slice(0, 4)))];
  const quarters = [...new Set(dated.map((m) => `${m.slice(0, 4)}-Q${Math.ceil(Number(m.slice(5)) / 3)}`))];
  // Đổi sang cơ sở không có kỳ đang chọn thì quay về toàn bộ thời gian
  const period = [...years, ...quarters, ...months].includes(reportPeriod) ? reportPeriod : 'all';
  const periodInvoices = invoices.filter((i) => inPeriod(i.billingMonth, period));

  // Thực thu lấy từ sổ thu chi (gồm cả các khoản thu gộp của những kỳ không còn hóa đơn chi tiết)
  const {
    invoiceIncome,
    depositKept,
    revenue: totalRevenue,
    expense: totalExpense,
    profit: netProfit,
    expenseByCategory,
    depositReceived,
    depositRefunded,
  } = summarizeBusiness(transactions, contracts, period);

  const incomplete = isIncompletePeriod(period, curMonth);
  const prevKey = incomplete ? null : previousPeriod(period);
  const prevBiz = prevKey ? summarizeBusiness(transactions, contracts, prevKey) : null;
  const prevHasData = !!(prevBiz && (prevBiz.revenue !== 0 || prevBiz.expense !== 0 || prevBiz.profit !== 0));
  const revDelta = prevBiz && prevHasData ? comparePeriodDelta(totalRevenue, prevBiz.revenue) : null;
  const expDelta = prevBiz && prevHasData ? comparePeriodDelta(totalExpense, prevBiz.expense) : null;
  const profitDelta = prevBiz && prevHasData ? comparePeriodDelta(netProfit, prevBiz.profit) : null;

  const aging = summarizeDebtAging(invoices, today, period);
  const multiProp = summarizePropertiesForPeriod({
    properties: visibleProperties,
    rooms: allRooms,
    invoices: allInvoices,
    transactions: allTransactions,
    contracts: allContracts,
    period,
  });

  const roomStats = Object.values(
    periodInvoices
      .filter((i) => i.status !== 'draft')
      .reduce<Record<string, { code: string; paid: number; debt: number }>>((m, i) => {
        const r = m[i.roomCode] || (m[i.roomCode] = { code: i.roomCode, paid: 0, debt: 0 });
        r.paid += i.paidAmount;
        r.debt += Math.max(0, i.totalAmount - i.paidAmount);
        return m;
      }, {})
  );
  const bestRooms = roomStats
    .filter((r) => r.paid > 0)
    .sort((a, b) => b.paid - a.paid)
    .slice(0, 3);
  const watchRooms = roomStats
    .filter((r) => r.debt > 0)
    .sort((a, b) => b.debt - a.debt)
    .slice(0, 3);
  const pctOf = (v: number, total: number) => (total > 0 ? Math.round((v / total) * 100) : 0);

  const renderDeltaBadge = (
    d: ReturnType<typeof comparePeriodDelta> | null,
    invertColors = false
  ) => {
    if (incomplete) {
      return (
        <div className="text-[11px] font-medium text-slate-400 mt-1">
          Kỳ chưa kết thúc
        </div>
      );
    }
    if (!prevKey) return null;
    if (!prevHasData) {
      return (
        <div className="text-[11px] font-medium text-slate-400 mt-1">
          Chưa có dữ liệu kỳ trước ({reportPeriodLabel(prevKey)})
        </div>
      );
    }
    if (!d) return null;
    if (d.direction === 'flat') {
      return (
        <div className="text-[11px] font-medium text-slate-400 mt-1">
          Bằng kỳ trước ({reportPeriodLabel(prevKey)})
        </div>
      );
    }
    const positive = invertColors ? d.direction === 'down' : d.direction === 'up';
    const cls = positive ? 'text-emerald-600' : 'text-rose-600';
    const arrow = d.direction === 'up' ? '↑' : '↓';
    const pctText =
      d.pct !== null
        ? `${d.pct > 0 ? '+' : ''}${(d.pct * 100).toFixed(1).replace('.', ',')}%`
        : formatVND(d.delta, true);
    return (
      <div className={`text-[11px] font-semibold mt-1 tabular-nums ${cls}`}>
        {arrow} {pctText} so với {reportPeriodLabel(prevKey)}
      </div>
    );
  };

  const handleCopyReport = () => {
    const summary = `BÁO CÁO KINH DOANH - ${currentProperty.name}
- Kỳ: ${reportPeriodLabel(period)}
- Doanh thu thực thu: ${formatVND(totalRevenue)}
- Chi phí: ${formatVND(totalExpense)}
- Lợi nhuận ròng: ${formatVND(netProfit)}
- Công nợ kỳ: ${formatVND(aging.totalAmount)} (quá hạn: ${formatVND(aging.overdueAmount)})
- Tỷ lệ lấp đầy: ${occupancyRate}% (${occupiedRooms.length}/${propertyRooms.length} phòng)`;
    navigator.clipboard?.writeText(summary);
    showToast('Đã sao chép số liệu báo cáo kinh doanh!');
  };

  const handleExportReportCsv = () => {
    const rows: (string | number)[][] = [
      ['Tháng', 'Thu tiền hóa đơn', 'Cọc trừ vào nợ', 'Doanh thu', 'Chi phí', 'Lợi nhuận', 'Nhận cọc', 'Hoàn cọc'],
      ...[...months.filter((m) => m === period || inPeriod(m, period)).reverse(), period].map((m, i, all) => {
        const s = summarizeBusiness(transactions, contracts, m);
        return [
          i === all.length - 1 ? `Cộng ${reportPeriodLabel(m)}` : reportPeriodLabel(m),
          s.invoiceIncome,
          s.depositKept,
          s.revenue,
          s.expense,
          s.profit,
          s.depositReceived,
          s.depositRefunded,
        ];
      }),
    ];
    const csv = formatReportCsv(rows);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `Bao-cao-kinh-doanh-${period === 'all' ? 'tat-ca' : period}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    showToast('Đã xuất file Excel/CSV Báo cáo kinh doanh!');
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-slate-900">Báo cáo kinh doanh</h1>
          <p className="text-xs text-slate-500 mt-0.5">
            {reportPeriodLabel(period)} · {currentProperty.name}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <select
            aria-label="Kỳ báo cáo"
            value={period}
            onChange={(e) => setReportPeriod(e.target.value)}
            className="px-3 py-2 rounded-xl border border-slate-200 bg-white text-xs font-semibold text-slate-700"
          >
            <option value="all">Toàn bộ thời gian</option>
            {([['Năm', years], ['Quý', quarters], ['Tháng', months]] as const).map(([group, list]) => (
              <optgroup key={group} label={group}>
                {list.map((p) => (
                  <option key={p} value={p}>
                    {reportPeriodLabel(p)}
                  </option>
                ))}
              </optgroup>
            ))}
          </select>
          <button
            type="button"
            onClick={handleCopyReport}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700"
          >
            <Copy className="w-3.5 h-3.5" />
            Sao chép số liệu
          </button>
          <button
            type="button"
            onClick={handleExportReportCsv}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700"
          >
            <Download className="w-3.5 h-3.5" />
            Xuất báo cáo
          </button>
        </div>
      </div>

      {/* 4 KPI Cards + So sánh kỳ trước */}
      <div
        className={`grid ${
          isMobilePreview
            ? 'grid-cols-2 gap-3'
            : 'grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4'
        }`}
      >
        <div className="bg-white rounded-2xl border border-slate-200/80 p-4 sm:p-5 shadow-2xs">
          <div className="flex items-center gap-2 text-xs text-slate-500 mb-1.5">
            <span className="p-1.5 rounded-lg bg-emerald-50 text-emerald-600 shrink-0">
              <ArrowUpRight className="w-4 h-4" />
            </span>
            <span className="truncate">Doanh thu thực thu</span>
          </div>
          <div
            className={`${
              isMobilePreview ? 'text-base' : 'text-2xl'
            } font-extrabold text-slate-900 tabular-nums`}
          >
            {formatVND(totalRevenue)}
          </div>
          {renderDeltaBadge(revDelta)}
        </div>

        <div className="bg-white rounded-2xl border border-slate-200/80 p-4 sm:p-5 shadow-2xs">
          <div className="flex items-center gap-2 text-xs text-slate-500 mb-1.5">
            <span className="p-1.5 rounded-lg bg-amber-50 text-amber-600 shrink-0">
              <ArrowDownRight className="w-4 h-4" />
            </span>
            <span className="truncate">Chi phí</span>
          </div>
          <div
            className={`${
              isMobilePreview ? 'text-base' : 'text-2xl'
            } font-extrabold text-slate-900 tabular-nums`}
          >
            {formatVND(totalExpense)}
          </div>
          {renderDeltaBadge(expDelta, true)}
        </div>

        <div className="bg-white rounded-2xl border border-slate-200/80 p-4 sm:p-5 shadow-2xs">
          <div className="flex items-center gap-2 text-xs text-slate-500 mb-1.5">
            <span className="p-1.5 rounded-lg bg-blue-50 text-blue-600 shrink-0">
              <TrendingUp className="w-4 h-4" />
            </span>
            <span className="truncate">Lợi nhuận</span>
          </div>
          <div
            className={`${
              isMobilePreview ? 'text-base' : 'text-2xl'
            } font-extrabold text-slate-900 tabular-nums`}
          >
            {formatVND(netProfit)}
          </div>
          {renderDeltaBadge(profitDelta)}
        </div>

        <div className="bg-white rounded-2xl border border-slate-200/80 p-4 sm:p-5 shadow-2xs">
          <div className="flex items-center gap-2 text-xs text-slate-500 mb-1.5">
            <span className="p-1.5 rounded-lg bg-slate-100 text-slate-700 shrink-0">
              <LayoutGrid className="w-4 h-4" />
            </span>
            <span className="truncate">
              Lấp đầy ({occupiedRooms.length}/{propertyRooms.length})
            </span>
          </div>
          <div
            className={`${
              isMobilePreview ? 'text-base' : 'text-2xl'
            } font-extrabold text-slate-900 tabular-nums`}
          >
            {occupancyRate}%
          </div>
        </div>
      </div>

      {/* Biểu đồ kết hợp Cột + Đường (Doanh thu · Chi phí · Lợi nhuận) */}
      <div className="bg-white rounded-2xl border border-slate-200/80 p-6 shadow-sm space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-sm font-bold text-slate-900">
            Doanh thu · Chi phí · Lợi nhuận 5 tháng gần nhất
          </h2>
          <div className="flex items-center gap-4 text-xs">
            <span className="inline-flex items-center gap-1.5 text-slate-600">
              <span className="w-2.5 h-2.5 rounded-full bg-blue-600" /> Thu
            </span>
            <span className="inline-flex items-center gap-1.5 text-slate-600">
              <span className="w-2.5 h-2.5 rounded-full bg-purple-600" /> Chi
            </span>
            <span className="inline-flex items-center gap-1.5 text-slate-600">
              <span className="w-2.5 h-2.5 rounded-full bg-emerald-500" /> Lợi nhuận
            </span>
          </div>
        </div>

        <div className="relative h-64 w-full pt-4">
          <svg viewBox="0 0 750 220" className="w-full h-full overflow-visible">
            {/* Grid lines */}
            {scale.ticks.map((tick, idx) => {
              const y = scale.y(tick);
              return (
                <g key={idx}>
                  <line x1="50" y1={y} x2="720" y2={y} stroke="#F1F5F9" strokeWidth="1" />
                  <text x="40" y={y + 4} textAnchor="end" className="fill-slate-400 text-[10px]">
                    {chartTickLabel(tick)}
                  </text>
                </g>
              );
            })}

            <line x1="50" y1={scale.y(0)} x2="720" y2={scale.y(0)} stroke="#94A3B8" strokeWidth="1" />

            {/* Area between profit line and zero */}
            <polygon
              points={[
                `130,${scale.y(0)}`,
                ...monthlyChart.map((pt, i) => {
                  const x = 130 + i * 135;
                  const y = scale.y(pt.profit);
                  return `${x},${y}`;
                }),
                `${130 + (monthlyChart.length - 1) * 135},${scale.y(0)}`,
              ].join(' ')}
              fill="rgba(16, 185, 129, 0.08)"
            />

            {/* Bars */}
            {monthlyChart.map((pt, i) => {
              const xCenter = 130 + i * 135;
              const incH = scale.y(0) - scale.y(pt.income);
              const expH = Math.max(4, scale.y(0) - scale.y(pt.expense));
              return (
                <g
                  key={pt.month}
                  onMouseEnter={() => setHoveredChartIdx(i)}
                  onMouseLeave={() => setHoveredChartIdx(null)}
                  className="cursor-pointer"
                >
                  {/* Income bar */}
                  <rect
                    x={xCenter - 20}
                    y={scale.y(0) - incH}
                    width="20"
                    height={incH}
                    rx="3"
                    fill="#0284C7"
                  />
                  {/* Expense bar */}
                  <rect
                    x={xCenter + 2}
                    y={scale.y(0) - expH}
                    width="18"
                    height={expH}
                    rx="3"
                    fill="#9333EA"
                  />
                  {/* X-axis label */}
                  <text
                    x={xCenter}
                    y="204"
                    textAnchor="middle"
                    className="fill-slate-500 text-[10px] font-medium"
                  >
                    {pt.month}
                  </text>
                </g>
              );
            })}

            {/* Profit Line */}
            <polyline
              fill="none"
              stroke="#10B981"
              strokeWidth="2.5"
              points={monthlyChart
                .map((pt, i) => {
                  const x = 130 + i * 135;
                  const y = scale.y(pt.profit);
                  return `${x},${y}`;
                })
                .join(' ')}
            />

            {/* Profit Dots */}
            {monthlyChart.map((pt, i) => {
              const x = 130 + i * 135;
              const y = scale.y(pt.profit);
              return (
                <circle
                  key={pt.month}
                  cx={x}
                  cy={y}
                  r="4"
                  className="fill-emerald-500 stroke-white stroke-2"
                />
              );
            })}
          </svg>

          {hoveredChartIdx !== null && (
            <div className="absolute top-2 right-4 bg-slate-900 text-white rounded-xl px-3.5 py-2 text-xs shadow-lg space-y-0.5">
              <div className="font-bold">{monthlyChart[hoveredChartIdx].month}</div>
              <div className="text-sky-300">Thu: {formatVND(monthlyChart[hoveredChartIdx].income)}</div>
              <div className="text-purple-300">Chi: {formatVND(monthlyChart[hoveredChartIdx].expense)}</div>
              <div className="text-emerald-300 font-bold">
                Lợi nhuận: {formatVND(monthlyChart[hoveredChartIdx].profit)}
              </div>
            </div>
          )}
        </div>

        <p className="text-[11px] text-slate-400">
          Rê chuột vào cột hoặc điểm để xem số tiền. Cột và đường dùng chung một thang đo nên so sánh trực tiếp được.
        </p>
      </div>

      {/* Tuổi nợ & Công nợ quá hạn (AR Aging) */}
      <div className="bg-white rounded-2xl border border-slate-200/80 p-5 shadow-sm space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-bold text-slate-900">Tuổi nợ hóa đơn ({reportPeriodLabel(period)})</h3>
            <p className="text-xs text-slate-400">
              Còn phải thu {formatVND(aging.totalAmount)} ({aging.totalCount} hóa đơn)
              {aging.overdueCount > 0 ? ` · quá hạn ${formatVND(aging.overdueAmount)}` : ''}
            </p>
          </div>
          {aging.totalAmount > 0 && (
            <button
              type="button"
              onClick={onOpenInvoices}
              className="px-3 py-1.5 rounded-xl border border-slate-200 bg-slate-50 hover:bg-slate-100 text-xs font-semibold text-blue-600"
            >
              Mở Hóa đơn →
            </button>
          )}
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
          {aging.buckets.map((b) => {
            const barColor =
              b.key === 'over30'
                ? 'bg-rose-600'
                : b.key === 'd8_30'
                  ? 'bg-amber-500'
                  : b.key === 'd1_7'
                    ? 'bg-amber-400'
                    : 'bg-emerald-500';
            return (
              <div key={b.key} className="rounded-xl border border-slate-100 bg-slate-50/70 p-3 space-y-2">
                <div className="flex items-center justify-between gap-1">
                  <span className="font-semibold text-slate-700">{b.label}</span>
                  <span className="text-[11px] text-slate-400">{b.count} HĐ</span>
                </div>
                <div className="text-base font-extrabold text-slate-900 tabular-nums">
                  {formatVND(b.amount)}
                </div>
                <div className="w-full h-1.5 rounded-full bg-slate-200/70">
                  <div
                    className={`h-full rounded-full ${barColor}`}
                    style={{ width: `${pctOf(b.amount, aging.totalAmount)}%` }}
                  />
                </div>
                {b.rooms.length > 0 && (
                  <div className="text-[11px] text-slate-500 truncate" title={b.rooms.join(', ')}>
                    Phòng: {b.rooms.join(', ')}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>

      {/* Nguồn thu & Khoản chi */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="bg-white rounded-2xl border border-slate-200/80 p-5 shadow-sm space-y-4">
          <div>
            <h3 className="text-sm font-bold text-slate-900">Nguồn thu</h3>
            <p className="text-xs text-slate-400">Tổng {formatVND(totalRevenue)}</p>
          </div>
          <div className="space-y-3 text-xs">
            {[
              ['Thu tiền hóa đơn', invoiceIncome],
              ['Cọc trừ vào nợ khi trả phòng', depositKept],
            ].map(([label, value]) => (
              <div key={label}>
                <div className="flex justify-between mb-1">
                  <span className="text-slate-700">{label}</span>
                  <span className="font-bold text-slate-900">
                    {formatVND(Number(value))} ·{' '}
                    <span className="text-slate-400">{pctOf(Number(value), totalRevenue)}%</span>
                  </span>
                </div>
                <div className="w-full h-2 rounded-full bg-slate-100">
                  <div
                    className="h-full rounded-full bg-blue-600"
                    style={{ width: `${pctOf(Number(value), totalRevenue)}%` }}
                  />
                </div>
              </div>
            ))}
          </div>
          <p className="text-[11px] text-slate-500 border-t border-slate-100 pt-3">
            Tiền cọc giữ hộ khách, không tính vào lợi nhuận: nhận {formatVND(depositReceived)}, hoàn{' '}
            {formatVND(depositRefunded)}.
          </p>
        </div>

        <div className="bg-white rounded-2xl border border-slate-200/80 p-5 shadow-sm space-y-4">
          <div>
            <h3 className="text-sm font-bold text-slate-900">Khoản chi</h3>
            <p className="text-xs text-slate-400">Tổng {formatVND(totalExpense)}</p>
          </div>
          <div className="space-y-3 text-xs">
            {expenseByCategory.length === 0 && (
              <div className="text-slate-400 py-2">Chưa có khoản chi tại cơ sở này.</div>
            )}
            {expenseByCategory.map(([category, value]) => (
              <div key={category}>
                <div className="flex justify-between mb-1">
                  <span className="text-slate-700">{category}</span>
                  <span className="font-bold text-slate-900">
                    {formatVND(value)} ·{' '}
                    <span className="text-slate-400">{pctOf(value, totalExpense)}%</span>
                  </span>
                </div>
                <div className="w-full h-2 rounded-full bg-slate-100">
                  <div
                    className="h-full rounded-full bg-purple-600"
                    style={{ width: `${pctOf(value, totalExpense)}%` }}
                  />
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Theo cơ sở (đa cơ sở P&L) */}
      <div className="bg-white rounded-2xl border border-slate-200/80 p-5 shadow-sm space-y-3">
        <h3 className="text-sm font-bold text-slate-900">Theo cơ sở ({reportPeriodLabel(period)})</h3>
        <div className="overflow-x-auto" tabIndex={0} role="region" aria-label="Báo cáo theo cơ sở">
          <table className="w-full text-xs">
            <thead>
              <tr className="text-slate-400 border-b border-slate-100 text-left">
                <th className="py-2.5 px-3 font-medium">Cơ sở</th>
                <th className="py-2.5 px-3 font-medium">Phòng</th>
                <th className="py-2.5 px-3 font-medium">Lấp đầy</th>
                <th className="py-2.5 px-3 font-medium text-right">Đã lập HĐ</th>
                <th className="py-2.5 px-3 font-medium text-right">Doanh thu</th>
                <th className="py-2.5 px-3 font-medium text-right">Chi phí</th>
                <th className="py-2.5 px-3 font-medium text-right">Lợi nhuận</th>
                <th className="py-2.5 px-3 font-medium text-right">Còn nợ</th>
              </tr>
            </thead>
            <tbody className="tabular-nums">
              {multiProp.rows.map((row) => {
                const isCur = row.id === currentProperty.id;
                return (
                  <tr
                    key={row.id}
                    onClick={() => !isCur && onSelectProperty(row.id)}
                    className={`border-b border-slate-50 ${
                      isCur ? 'bg-blue-50/50' : 'hover:bg-slate-50 cursor-pointer'
                    }`}
                  >
                    <td className="py-3 px-3 font-bold text-slate-900">
                      {row.name}
                      {isCur && (
                        <span className="ml-2 px-1.5 py-0.5 rounded bg-blue-100 text-blue-700 text-[10px] font-semibold">
                          Đang xem
                        </span>
                      )}
                    </td>
                    <td className="py-3 px-3 text-slate-600">
                      {row.occupied}/{row.rooms}
                    </td>
                    <td className="py-3 px-3">
                      <span className="px-2 py-0.5 rounded-full bg-amber-50 text-amber-700 font-bold text-[11px]">
                        {row.occupancyRate}%
                      </span>
                    </td>
                    <td className="py-3 px-3 text-right text-slate-700">{formatVND(row.invoiced)}</td>
                    <td className="py-3 px-3 text-right font-bold text-emerald-600">{formatVND(row.revenue)}</td>
                    <td className="py-3 px-3 text-right text-slate-700">{formatVND(row.expense)}</td>
                    <td
                      className={`py-3 px-3 text-right font-bold ${
                        row.profit < 0 ? 'text-rose-600' : 'text-slate-900'
                      }`}
                    >
                      {formatVND(row.profit)}
                    </td>
                    <td className="py-3 px-3 text-right font-bold text-rose-600">{formatVND(row.debt)}</td>
                  </tr>
                );
              })}
              {multiProp.rows.length > 1 && (
                <tr className="bg-slate-50 font-bold text-slate-900 border-t border-slate-200">
                  <td className="py-3 px-3">Tổng cộng</td>
                  <td className="py-3 px-3">
                    {multiProp.totals.occupied}/{multiProp.totals.rooms}
                  </td>
                  <td className="py-3 px-3">{multiProp.totals.occupancyRate}%</td>
                  <td className="py-3 px-3 text-right">{formatVND(multiProp.totals.invoiced)}</td>
                  <td className="py-3 px-3 text-right text-emerald-700">{formatVND(multiProp.totals.revenue)}</td>
                  <td className="py-3 px-3 text-right">{formatVND(multiProp.totals.expense)}</td>
                  <td
                    className={`py-3 px-3 text-right ${
                      multiProp.totals.profit < 0 ? 'text-rose-700' : 'text-slate-900'
                    }`}
                  >
                    {formatVND(multiProp.totals.profit)}
                  </td>
                  <td className="py-3 px-3 text-right text-rose-700">{formatVND(multiProp.totals.debt)}</td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Phòng cho thuê tốt nhất & Phòng cần để ý */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="bg-white rounded-2xl border border-slate-200/80 p-5 shadow-sm space-y-4">
          <div>
            <h3 className="text-sm font-bold text-slate-900">Phòng cho thuê tốt nhất</h3>
            <p className="text-xs text-slate-400">
              Xếp theo tiền đã thu được, không phải tiền đã lập hóa đơn.
            </p>
          </div>
          <div className="space-y-3 text-xs">
            {bestRooms.length > 0 ? (
              bestRooms.map((item, idx) => (
                <div key={item.code} className="space-y-1">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <span className="w-5 h-5 rounded-full bg-blue-600 text-white text-[10px] font-bold flex items-center justify-center">
                        {idx + 1}
                      </span>
                      <span className="font-bold text-blue-600">{item.code}</span>
                      <span className="text-slate-400">· nợ {formatVND(item.debt)}</span>
                    </div>
                    <span className="font-bold text-slate-900">{formatVND(item.paid)}</span>
                  </div>
                  <div className="w-full h-1.5 rounded-full bg-slate-100">
                    <div
                      className="h-full rounded-full bg-slate-800"
                      style={{ width: `${pctOf(item.paid, bestRooms[0].paid)}%` }}
                    />
                  </div>
                </div>
              ))
            ) : (
              <div className="text-slate-400 py-2">Chưa có dữ liệu thu tiền của cơ sở này.</div>
            )}
          </div>
        </div>

        <div className="bg-white rounded-2xl border border-slate-200/80 p-5 shadow-sm space-y-4">
          <div>
            <h3 className="text-sm font-bold text-slate-900">Phòng cần để ý</h3>
            <p className="text-xs text-slate-400">Thu được ít nhất trong kỳ, hoặc đang nợ nhiều.</p>
          </div>
          <div className="space-y-3 text-xs">
            {watchRooms.length > 0 ? (
              watchRooms.map((item, idx) => (
                <div key={item.code} className="space-y-1">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <span className="w-5 h-5 rounded-full bg-rose-600 text-white text-[10px] font-bold flex items-center justify-center">
                        {idx + 1}
                      </span>
                      <span className="font-bold text-blue-600">{item.code}</span>
                      <span className="text-slate-400">· đã thu {formatVND(item.paid)}</span>
                    </div>
                    <span className="font-bold text-rose-600">nợ {formatVND(item.debt)}</span>
                  </div>
                  <div className="w-full h-1.5 rounded-full bg-slate-100">
                    <div
                      className="h-full rounded-full bg-rose-500"
                      style={{ width: `${pctOf(item.debt, watchRooms[0].debt)}%` }}
                    />
                  </div>
                </div>
              ))
            ) : (
              <div className="text-slate-400 py-2">Chưa có phòng phát sinh cảnh báo tại cơ sở này.</div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
