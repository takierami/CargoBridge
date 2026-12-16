import { useEffect, useMemo, useState } from 'react'
import { FileText, Pencil, Phone, Plus, Search, Trash2, Users, Wallet } from 'lucide-react'
import { toast } from 'sonner'
import { useAppStore } from '../../../store/appStore'
import { stockService } from '../../../services/stockService'
import type { StockCustomer, StockCustomerInput } from '../../../types/stock'
import { cn } from '../../utils/cn'
import { FILTER_INPUT, PRIMARY_CTA } from '../ui/responsive'
import { fmtDate, fmtMoney, num } from './format'
import { PaymentDialog } from './PaymentDialog'
import { SellerForm } from './SellerForm'
import { StatementDialog } from './StatementDialog'

interface Props {
  sellers: StockCustomer[]
  canWrite: boolean
  /** Seller whose statement opens on mount (deep link `?tab=sellers&customer=<id>`). */
  initialStatementId?: string | null
  /** Called once the deep link has been opened, so the page can drop it from the URL. */
  onDeepLinkUsed?: () => void
  onChanged: () => Promise<void>
}

type Dialog =
  | { kind: 'form'; seller?: StockCustomer }
  | { kind: 'payment'; id: string }
  | { kind: 'statement'; id: string }
  | null

/** Seller accounts: who owes what, with statement, payment and CRUD. Balances come from the server. */
export function SellersPanel({ sellers, canWrite, initialStatementId, onDeepLinkUsed, onChanged }: Props) {
  const { t } = useAppStore()
  const [search, setSearch] = useState('')
  const [owingOnly, setOwingOnly] = useState(false)
  const [dialog, setDialog] = useState<Dialog>(
    initialStatementId && sellers.some(s => s.id === initialStatementId) ? { kind: 'statement', id: initialStatementId } : null,
  )

  useEffect(() => {
    if (initialStatementId) onDeepLinkUsed?.()
    // Mount only: the statement dialog already captured the id in state.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase()
    return sellers
      .filter(s => (!owingOnly || num(s.balance) > 0) &&
        (!q || [s.name, s.phone, s.city, s.code].some(v => (v || '').toLowerCase().includes(q))))
      // Biggest debts first: that is the list the owner calls through.
      .sort((a, b) => num(b.balance) - num(a.balance) || a.name.localeCompare(b.name))
  }, [sellers, search, owingOnly])

  const totalOwed = useMemo(() => filtered.reduce((s, c) => s + Math.max(0, num(c.balance)), 0), [filtered])
  const owingCount = useMemo(() => filtered.filter(c => num(c.balance) > 0).length, [filtered])
  const currency = sellers[0]?.currency || 'DZD'
  // Look sellers up by id so dialogs always show the freshly reloaded balance.
  const byId = (id: string) => sellers.find(s => s.id === id)

  const save = async (data: StockCustomerInput, existing?: StockCustomer) => {
    try {
      if (existing) await stockService.updateCustomer(existing.id, data)
      else await stockService.createCustomer(data)
      toast.success(t('common.success'))
      setDialog(null)
      await onChanged()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t('common.error'))
      throw err
    }
  }

  const remove = async (s: StockCustomer) => {
    // The server enforces this too; checking here gives a translated message without a round trip.
    if (num(s.balance) !== 0) {
      toast.error(t('stock.sellers.deleteBlocked'))
      return
    }
    if (!confirm(`${s.name}\n${t('stock.sellers.confirmDelete')}`)) return
    try {
      await stockService.deleteCustomer(s.id)
      toast.success(t('common.success'))
      await onChanged()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t('common.error'))
    }
  }

  const refresh = () => { void onChanged() }
  const paymentSeller = dialog?.kind === 'payment' ? byId(dialog.id) : undefined
  const statementSeller = dialog?.kind === 'statement' ? byId(dialog.id) : undefined

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <div className="relative min-w-48 flex-1">
          <Search className="absolute start-3 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400" />
          <input value={search} onChange={e => setSearch(e.target.value)} placeholder={t('stock.sellers.searchPlaceholder')} className={FILTER_INPUT} />
        </div>
        <label className="inline-flex min-h-11 cursor-pointer items-center gap-2 text-sm text-gray-700 dark:text-gray-300">
          <input type="checkbox" checked={owingOnly} onChange={e => setOwingOnly(e.target.checked)} className="h-4 w-4" />
          {t('stock.sellers.owingOnly')}
        </label>
        {canWrite && (
          <button type="button" onClick={() => setDialog({ kind: 'form' })} className={cn(PRIMARY_CTA, 'inline-flex items-center gap-2')}>
            <Plus className="h-4 w-4" /> {t('stock.sellers.add')}
          </button>
        )}
      </div>

      {filtered.length > 0 && (
        <p className="text-sm text-gray-600 dark:text-gray-300">
          {t('stock.stats.owed')}: <b className={totalOwed > 0 ? 'text-red-600' : 'text-green-600'}>{fmtMoney(totalOwed, currency)}</b>
          <span className="text-gray-400"> · {owingCount} / {filtered.length}</span>
        </p>
      )}

      {filtered.length === 0 ? (
        <div className="py-16 text-center text-gray-500">
          <Users className="mx-auto mb-3 h-12 w-12 opacity-40" />
          <p>{t('stock.sellers.empty')}</p>
        </div>
      ) : (
        <ul className="space-y-2">
          {filtered.map(s => {
            const bal = num(s.balance)
            const state = bal > 0 ? 'owes' : bal < 0 ? 'credit' : 'settled'
            return (
              <li key={s.id} className="flex flex-wrap items-center gap-3 rounded-2xl border border-gray-200 bg-white p-4 dark:border-gray-700 dark:bg-gray-800">
                <button type="button" onClick={() => setDialog({ kind: 'statement', id: s.id })} className="min-w-0 flex-1 basis-56 text-start">
                  <p className="flex items-center gap-2">
                    <span className="truncate font-semibold text-gray-900 dark:text-white">{s.name}</span>
                    <span className="font-mono text-xs text-gray-400" dir="ltr">{s.code}</span>
                  </p>
                  <p className="flex flex-wrap items-center gap-x-2 text-sm text-gray-600 dark:text-gray-400">
                    {s.phone && <span className="inline-flex items-center gap-1" dir="ltr"><Phone className="h-3 w-3" />{s.phone}</span>}
                    {s.city && <span>{s.city}</span>}
                  </p>
                  <p className="text-xs text-gray-500">
                    {t('stock.sellers.invoiced')}: {fmtMoney(s.invoicedTotal ?? 0, s.currency)} · {t('stock.sellers.paidTotal')}: {fmtMoney(s.paidTotal ?? 0, s.currency)}
                    {s.lastInvoiceDate ? ` · ${t('stock.sellers.lastPurchase')}: ${fmtDate(s.lastInvoiceDate)}` : ''}
                  </p>
                </button>
                <div className="text-end">
                  <p className={cn('text-lg font-bold',
                    state === 'owes' ? 'text-red-600' : state === 'credit' ? 'text-blue-600' : 'text-green-600')} dir="ltr">
                    {fmtMoney(Math.abs(bal), s.currency)}
                  </p>
                  <p className="text-xs font-medium text-gray-500">{t(`stock.sellers.${state}`)}</p>
                </div>
                <div className="flex gap-1">
                  <button type="button" onClick={() => setDialog({ kind: 'statement', id: s.id })} title={t('stock.sellers.statement')}
                    className="min-h-10 rounded-lg px-2.5 text-blue-600 hover:bg-blue-50 dark:hover:bg-blue-900/20">
                    <FileText className="h-4 w-4" />
                  </button>
                  {canWrite && (
                    <>
                      <button type="button" onClick={() => setDialog({ kind: 'payment', id: s.id })} title={t('stock.sellers.payment')}
                        className="min-h-10 rounded-lg px-2.5 text-green-600 hover:bg-green-50 dark:hover:bg-green-900/20">
                        <Wallet className="h-4 w-4" />
                      </button>
                      <button type="button" onClick={() => setDialog({ kind: 'form', seller: s })} title={t('stock.sellers.edit')}
                        className="min-h-10 rounded-lg px-2.5 text-gray-600 hover:bg-gray-100 dark:text-gray-300 dark:hover:bg-gray-700">
                        <Pencil className="h-4 w-4" />
                      </button>
                      <button type="button" onClick={() => void remove(s)} title={t('common.delete')}
                        className="min-h-10 rounded-lg px-2.5 text-red-600 hover:bg-red-50 dark:hover:bg-red-900/20">
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </>
                  )}
                </div>
              </li>
            )
          })}
        </ul>
      )}

      {dialog?.kind === 'form' && (
        <SellerForm initial={dialog.seller} onCancel={() => setDialog(null)} onSave={data => save(data, dialog.seller)} />
      )}
      {paymentSeller && (
        <PaymentDialog seller={paymentSeller} onClose={() => setDialog(null)} onSaved={() => { setDialog(null); refresh() }} />
      )}
      {statementSeller && (
        <StatementDialog seller={statementSeller} canWrite={canWrite} onClose={() => setDialog(null)} onChanged={refresh} />
      )}
    </div>
  )
}
