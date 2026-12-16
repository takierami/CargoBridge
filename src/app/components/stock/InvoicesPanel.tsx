import { useMemo, useState } from 'react'
import { Ban, BookUser, FileText, Printer, Search, Wallet } from 'lucide-react'
import { toast } from 'sonner'
import { useAppStore } from '../../../store/appStore'
import { stockService } from '../../../services/stockService'
import type { Agent } from '../../../types'
import type { SalesInvoice } from '../../../types/stock'
import { cn } from '../../utils/cn'
import { FILTER_INPUT, SELECT_TOUCH } from '../ui/responsive'
import { fmtDate, fmtMoney, num } from './format'

interface Props {
  invoices: SalesInvoice[]
  agents: Agent[]
  initialAgentId?: string
  onPrint: (invoice: SalesInvoice) => void
  /** Opens the seller account statement (for invoices linked to a seller). */
  onOpenSeller: (customerId: string) => void
  onChanged: () => Promise<void>
}

export function InvoicesPanel({ invoices, agents, initialAgentId = 'all', onPrint, onOpenSeller, onChanged }: Props) {
  const { t } = useAppStore()
  const [search, setSearch] = useState('')
  const [agentFilter, setAgentFilter] = useState(initialAgentId)
  const [statusFilter, setStatusFilter] = useState('all')

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase()
    return invoices.filter(inv =>
      (agentFilter === 'all' || (agentFilter === 'none' ? !inv.agentId : inv.agentId === agentFilter)) &&
      (statusFilter === 'all' || inv.status === statusFilter) &&
      (!q || [inv.invoiceNumber, inv.customerName, inv.customerPhone, inv.customerCode].some(v => (v || '').toLowerCase().includes(q))),
    )
  }, [invoices, search, agentFilter, statusFilter])

  const totals = useMemo(() => {
    const issued = filtered.filter(i => i.status === 'issued')
    return {
      total: issued.reduce((s, i) => s + num(i.total), 0),
      // Seller-account invoices are settled on the account (see Sellers tab), so only walk-in dues add up here.
      due: issued.filter(i => !i.customer).reduce((s, i) => s + num(i.balanceDue), 0),
      currency: issued[0]?.currency || 'DZD',
    }
  }, [filtered])

  const recordPayment = async (inv: SalesInvoice) => {
    const answer = prompt(t('stock.invoices.paymentPrompt', { max: fmtMoney(inv.total, inv.currency) }), String(num(inv.total)))
    if (answer === null) return
    const amount = num(answer.replace(',', '.'))
    try {
      await stockService.updateInvoice(inv.id, { amountPaid: String(amount) })
      toast.success(t('common.success'))
      await onChanged()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t('common.error'))
    }
  }

  const cancel = async (inv: SalesInvoice) => {
    const reason = prompt(`${inv.invoiceNumber}\n${t('stock.invoices.cancelPrompt')}`)
    if (reason === null) return
    try {
      await stockService.cancelInvoice(inv.id, reason)
      toast.success(t('common.success'))
      await onChanged()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t('common.error'))
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap gap-3">
        <div className="relative min-w-48 flex-1">
          <Search className="absolute start-3 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400" />
          <input value={search} onChange={e => setSearch(e.target.value)} placeholder={t('stock.invoices.searchPlaceholder')} className={FILTER_INPUT} />
        </div>
        <select value={agentFilter} onChange={e => setAgentFilter(e.target.value)} className={cn(SELECT_TOUCH, 'w-auto min-w-40')}>
          <option value="all">{t('stock.invoices.allAgents')}</option>
          <option value="none">{t('stock.seller.noAgent')}</option>
          {agents.map(a => <option key={a.id} value={a.id}>{a.name}</option>)}
        </select>
        <select value={statusFilter} onChange={e => setStatusFilter(e.target.value)} className={cn(SELECT_TOUCH, 'w-auto min-w-32')}>
          <option value="all">{t('stock.invoices.allStatuses')}</option>
          <option value="issued">{t('stock.invoices.statuses.issued')}</option>
          <option value="cancelled">{t('stock.invoices.statuses.cancelled')}</option>
        </select>
      </div>

      {filtered.length > 0 && (
        <div className="flex flex-wrap gap-x-6 gap-y-1 text-sm text-gray-600 dark:text-gray-300">
          <span>{t('stock.total')}: <b className="text-gray-900 dark:text-white">{fmtMoney(totals.total, totals.currency)}</b></span>
          <span>{t('stock.balance')}: <b className={totals.due > 0 ? 'text-amber-600' : 'text-green-600'}>{fmtMoney(totals.due, totals.currency)}</b></span>
        </div>
      )}

      {filtered.length === 0 ? (
        <div className="py-16 text-center text-gray-500">
          <FileText className="mx-auto mb-3 h-12 w-12 opacity-40" />
          <p>{t('stock.invoices.empty')}</p>
        </div>
      ) : (
        <ul className="space-y-2">
          {filtered.map(inv => {
            const cancelled = inv.status === 'cancelled'
            const due = num(inv.balanceDue)
            const onAccount = !!inv.customer
            return (
              <li key={inv.id} className={cn('flex flex-wrap items-center gap-3 rounded-2xl border border-gray-200 bg-white p-4 dark:border-gray-700 dark:bg-gray-800', cancelled && 'opacity-60')}>
                <div className="min-w-0 flex-1 basis-48">
                  <p className="flex items-center gap-2">
                    <span className="font-mono font-semibold text-gray-900 dark:text-white">{inv.invoiceNumber}</span>
                    <span className={cn('rounded-full px-2 py-0.5 text-[11px] font-medium',
                      cancelled ? 'bg-gray-200 text-gray-700 dark:bg-gray-700 dark:text-gray-300' : 'bg-blue-100 text-blue-700 dark:bg-blue-900/40 dark:text-blue-200')}>
                      {t(`stock.invoices.statuses.${inv.status}`)}
                    </span>
                  </p>
                  <p className="flex min-w-0 items-center gap-2 text-sm text-gray-700 dark:text-gray-300">
                    <span className="truncate">{inv.customerName}{inv.customerPhone ? ` · ${inv.customerPhone}` : ''}</span>
                    {onAccount && (
                      <button type="button" onClick={() => onOpenSeller(inv.customer!)} title={t('stock.sellers.statement')}
                        className="shrink-0 rounded-full bg-indigo-50 px-2 py-0.5 font-mono text-[11px] text-indigo-700 hover:bg-indigo-100 dark:bg-indigo-900/30 dark:text-indigo-200" dir="ltr">
                        {inv.customerCode}
                      </button>
                    )}
                  </p>
                  <p className="truncate text-xs text-gray-500">
                    {fmtDate(inv.invoiceDate)} · {inv.items.reduce((s, l) => s + l.quantity, 0)} u.
                    {inv.agentName ? ` · ${t('stock.invoices.agent')}: ${inv.agentName}` : ''}
                  </p>
                </div>
                <div className="text-end">
                  <p className={cn('font-bold text-gray-900 dark:text-white', cancelled && 'line-through')}>{fmtMoney(inv.total, inv.currency)}</p>
                  {!cancelled && !onAccount && due > 0 && <p className="text-xs font-medium text-amber-600">{t('stock.balance')}: {fmtMoney(due, inv.currency)}</p>}
                </div>
                <div className="flex gap-1">
                  <button type="button" onClick={() => onPrint(inv)} title={t('stock.invoices.print')}
                    className="min-h-10 rounded-lg px-2.5 text-gray-600 hover:bg-gray-100 dark:text-gray-300 dark:hover:bg-gray-700">
                    <Printer className="h-4 w-4" />
                  </button>
                  {!cancelled && (
                    <>
                      {onAccount ? (
                        <button type="button" onClick={() => onOpenSeller(inv.customer!)} title={t('stock.sellers.statement')}
                          className="min-h-10 rounded-lg px-2.5 text-indigo-600 hover:bg-indigo-50 dark:hover:bg-indigo-900/20">
                          <BookUser className="h-4 w-4" />
                        </button>
                      ) : (
                        <button type="button" onClick={() => void recordPayment(inv)} title={t('stock.invoices.recordPayment')}
                          className="min-h-10 rounded-lg px-2.5 text-green-600 hover:bg-green-50 dark:hover:bg-green-900/20">
                          <Wallet className="h-4 w-4" />
                        </button>
                      )}
                      <button type="button" onClick={() => void cancel(inv)} title={t('stock.invoices.cancel')}
                        className="min-h-10 rounded-lg px-2.5 text-red-600 hover:bg-red-50 dark:hover:bg-red-900/20">
                        <Ban className="h-4 w-4" />
                      </button>
                    </>
                  )}
                </div>
              </li>
            )
          })}
        </ul>
      )}
    </div>
  )
}
