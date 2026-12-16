import type { TFunction } from '../../../locales'
import type { CustomerStatement, StatementRow } from '../../../types/stock'
import { escapeHtml as e, fmtDate, fmtMoney, localToday, num } from './format'

/** Human label for a statement row, in the user's language (shared by screen and print). */
export const statementRowLabel = (r: StatementRow, t: TFunction): string =>
  [
    r.units ? `${r.units} ${t('stock.statement.units')}` : '',
    r.method ? t(`stock.payment.methods.${r.method}`) : '',
    r.description,
  ].filter(Boolean).join(' · ')

/** Opens a print-ready account statement (relevé) for one seller. All text is escaped. */
export function printStatement(
  st: CustomerStatement,
  opts: { t: TFunction; companyName: string; rtl: boolean },
) {
  const { t, companyName, rtl } = opts
  const c = st.customer
  const cur = c.currency
  const m = (v: string) => (num(v) ? e(fmtMoney(v, cur)) : '')
  const period = st.dateFrom || st.dateTo
    ? `${e(t('stock.statement.from'))} ${e(st.dateFrom ? fmtDate(st.dateFrom) : '…')} ${e(t('stock.statement.to'))} ${e(st.dateTo ? fmtDate(st.dateTo) : fmtDate(localToday()))}`
    : e(t('stock.statement.all'))
  const rows = st.rows
    .map(r => `<tr><td>${e(fmtDate(r.date))}</td><td class="mono">${e(r.reference)}</td>
      <td>${e([t(`stock.statement.types.${r.type}`), statementRowLabel(r, t)].filter(Boolean).join(' · '))}</td>
      <td class="n">${m(r.debit)}</td><td class="n">${m(r.credit)}</td><td class="n">${e(fmtMoney(r.balance, cur))}</td></tr>`)
    .join('')
  const closing = num(st.closingBalance)

  const html = `<!doctype html><html dir="${rtl ? 'rtl' : 'ltr'}"><head><meta charset="utf-8">
<title>${e(t('stock.statement.title'))} ${e(c.code)}</title>
<style>
  *{box-sizing:border-box} body{font-family:system-ui,Segoe UI,Tahoma,Arial,sans-serif;color:#111;margin:0;padding:28px;font-size:13px}
  .top{display:flex;justify-content:space-between;align-items:flex-start;border-bottom:2px solid #111;padding-bottom:12px}
  h1{margin:0;font-size:20px} .company{font-size:16px;font-weight:700}
  .meta{margin:14px 0;display:grid;grid-template-columns:1fr 1fr;gap:4px 24px}
  .meta b{display:inline-block;min-width:80px;color:#555;font-weight:500}
  table{width:100%;border-collapse:collapse} th,td{padding:6px;border-bottom:1px solid #ddd;text-align:start}
  th{background:#f3f4f6;font-size:12px} .n{text-align:end;white-space:nowrap} .mono{font-family:ui-monospace,Consolas,monospace}
  .bf td{font-style:italic;color:#444} tfoot td{font-weight:700;border-top:2px solid #111}
  .due{margin-top:16px;margin-inline-start:auto;width:320px;border:2px solid #111;padding:10px 14px;display:flex;justify-content:space-between;font-size:16px;font-weight:700}
  .sign{margin-top:48px;display:flex;justify-content:flex-end} .sign div{border-top:1px solid #999;padding-top:6px;width:220px;text-align:center;color:#555}
  @media print{body{padding:12px}}
</style></head><body>
<div class="top">
  <div class="company">${e(companyName)}</div>
  <div style="text-align:end"><h1>${e(t('stock.statement.title'))}</h1><div>${period}</div></div>
</div>
<div class="meta">
  <div><b>${e(t('stock.print.client'))}</b> ${e(c.name)} <span class="mono">(${e(c.code)})</span></div>
  <div><b>${e(t('stock.print.phone'))}</b> ${e(c.phone || '—')}</div>
  <div><b>${e(t('stock.sellers.city'))}</b> ${e(c.city || '—')}</div>
  <div><b>${e(t('stock.print.date'))}</b> ${e(fmtDate(localToday()))}</div>
</div>
<table><thead><tr><th>${e(t('stock.statement.date'))}</th><th>${e(t('stock.statement.reference'))}</th><th>${e(t('stock.statement.description'))}</th>
<th class="n">${e(t('stock.statement.debit'))}</th><th class="n">${e(t('stock.statement.credit'))}</th><th class="n">${e(t('stock.statement.balance'))}</th></tr></thead>
<tbody>
<tr class="bf"><td colspan="5">${e(t('stock.statement.broughtForward'))}</td><td class="n">${e(fmtMoney(st.openingBalance, cur))}</td></tr>
${rows}
</tbody>
<tfoot><tr><td colspan="3">${e(t('stock.statement.totals'))}</td><td class="n">${e(fmtMoney(st.totalDebit, cur))}</td><td class="n">${e(fmtMoney(st.totalCredit, cur))}</td><td></td></tr></tfoot>
</table>
<div class="due"><span>${e(t('stock.statement.closing'))}</span><span>${e(fmtMoney(closing, cur))}</span></div>
<div class="sign"><div>${e(t('stock.print.signature'))}</div></div>
</body></html>`

  const win = window.open('', '_blank', 'width=820,height=900')
  if (!win) {
    alert('Please allow popups to print')
    return
  }
  win.document.open()
  win.document.write(html)
  win.document.close()
  win.focus()
  setTimeout(() => win.print(), 300)
}
