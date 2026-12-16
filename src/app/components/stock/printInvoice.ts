import type { TFunction } from '../../../locales'
import type { SalesInvoice } from '../../../types/stock'
import { escapeHtml as e, fmtDate, fmtMoney, num } from './format'

/** Opens a print-ready A5/A4 facture in a popup (same approach as ReceiptPrintModal). */
export function printInvoice(
  inv: SalesInvoice,
  opts: { t: TFunction; companyName: string; rtl: boolean },
) {
  const { t, companyName, rtl } = opts
  const cur = inv.currency
  const rows = inv.items
    .map(
      (it, i) => `<tr>
        <td>${i + 1}</td><td class="mono">${e(it.code)}</td><td>${e(it.name)}</td>
        <td class="n">${e(it.quantity)}</td><td class="n">${e(fmtMoney(it.unitPrice, cur))}</td>
        <td class="n">${e(fmtMoney(it.lineTotal, cur))}</td></tr>`,
    )
    .join('')
  const discountRow =
    num(inv.discount) > 0
      ? `<tr><td>${e(t('stock.discount'))}</td><td class="n">− ${e(fmtMoney(inv.discount, cur))}</td></tr>`
      : ''

  const html = `<!doctype html><html dir="${rtl ? 'rtl' : 'ltr'}"><head><meta charset="utf-8">
<title>${e(inv.invoiceNumber)}</title>
<style>
  *{box-sizing:border-box} body{font-family:system-ui,Segoe UI,Tahoma,Arial,sans-serif;color:#111;margin:0;padding:28px;font-size:13px}
  .top{display:flex;justify-content:space-between;align-items:flex-start;border-bottom:2px solid #111;padding-bottom:12px}
  h1{margin:0;font-size:22px} .company{font-size:16px;font-weight:700}
  .meta{margin:14px 0;display:grid;grid-template-columns:1fr 1fr;gap:4px 24px}
  .meta b{display:inline-block;min-width:70px;color:#555;font-weight:500}
  table{width:100%;border-collapse:collapse} th,td{padding:7px 6px;border-bottom:1px solid #ddd;text-align:start}
  th{background:#f3f4f6;font-size:12px} .n{text-align:end;white-space:nowrap} .mono{font-family:ui-monospace,Consolas,monospace}
  .totals{margin-top:12px;margin-inline-start:auto;width:300px} .totals td{border:none;padding:4px 6px}
  .grand td{font-size:16px;font-weight:700;border-top:2px solid #111}
  .stamp{color:#b91c1c;border:3px solid #b91c1c;display:inline-block;padding:4px 14px;font-weight:800;transform:rotate(-8deg);margin-top:8px}
  .sign{margin-top:48px;display:flex;justify-content:flex-end} .sign div{border-top:1px solid #999;padding-top:6px;width:220px;text-align:center;color:#555}
  @media print{body{padding:12px}}
</style></head><body>
<div class="top">
  <div><div class="company">${e(companyName)}</div></div>
  <div style="text-align:end"><h1>${e(t('stock.print.invoice'))}</h1><div class="mono">${e(inv.invoiceNumber)}</div>
  ${inv.status === 'cancelled' ? `<div class="stamp">${e(t('stock.print.cancelled'))}</div>` : ''}</div>
</div>
<div class="meta">
  <div><b>${e(t('stock.print.client'))}</b> ${e(inv.customerName)}</div>
  <div><b>${e(t('stock.print.date'))}</b> ${e(fmtDate(inv.invoiceDate))}</div>
  <div><b>${e(t('stock.print.phone'))}</b> ${e(inv.customerPhone || '—')}</div>
  <div><b>${e(t('stock.print.agent'))}</b> ${e(inv.agentName || '—')}</div>
</div>
<table><thead><tr><th>#</th><th>${e(t('stock.print.code'))}</th><th>${e(t('stock.print.product'))}</th>
<th class="n">${e(t('stock.print.qty'))}</th><th class="n">${e(t('stock.print.unitPrice'))}</th><th class="n">${e(t('stock.print.amount'))}</th></tr></thead>
<tbody>${rows}</tbody></table>
<table class="totals">
  <tr><td>${e(t('stock.subtotal'))}</td><td class="n">${e(fmtMoney(inv.subtotal, cur))}</td></tr>
  ${discountRow}
  <tr class="grand"><td>${e(t('stock.total'))}</td><td class="n">${e(fmtMoney(inv.total, cur))}</td></tr>
  <tr><td>${e(t('stock.paid'))}</td><td class="n">${e(fmtMoney(inv.amountPaid, cur))}</td></tr>
  <tr><td><b>${e(t('stock.balance'))}</b></td><td class="n"><b>${e(fmtMoney(inv.balanceDue, cur))}</b></td></tr>
</table>
${inv.notes ? `<p style="margin-top:16px;color:#444;white-space:pre-wrap">${e(inv.notes)}</p>` : ''}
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
