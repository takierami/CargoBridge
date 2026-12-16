import { useCallback, useEffect, useState } from 'react'
import { Ban, Printer, Wallet, X } from 'lucide-react'
import { toast } from 'sonner'
import { useAppStore } from '../../../store/appStore'
import { stockService } from '../../../services/stockService'
import type { CustomerStatement, StockCustomer } from '../../../types/stock'
import { cn } from '../../utils/cn'
import { INPUT_TOUCH } from '../ui/responsive'
import { fmtDate, fmtMoney, localToday, num } from './format'
import { PaymentDialog } from './PaymentDialog'
import { printStatement, statementRowLabel } from './printStatement'

interface Props {
  seller: StockCustomer
  canWrite: boolean
  onClose: () => void
  /** Called after a payment is recorded or voided so the list balances refresh. */
  onChanged: () => void
}

const monthStart = () => `${localToday().slice(0, 8)}01`

export function StatementDialog({ seller, canWrite, onClose, onChanged }: Props) {
  const { t, language, companyName, companyNameFr } = useAppStore()
  const [from, setFrom] = useState('')
  const [to, setTo] = useState('')
  const [st, setSt] = useState<CustomerStatement | null>(null)
  const [loading, setLoading] = useState(true)
  const [paying, setPaying] = useState(false)

  const load = useCallback(async () => {
    setLoading(true)
    try {
      setSt(await stockService.statement(seller.id, from || undefined, to || undefined))
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t('common.error'))
    } finally {
      setLoading(false)
    }
  }, [seller.id, from, to, t])

  useEffect(() => { void load() }, [load])

  const voidPayment = async (id: string, ref: string) => {
    const reason = prompt(`${ref}\n${t('stock.payment.voidPrompt')}`)
    if (reason === null) return
    try {
      await stockService.voidPayment(id, reason)
      toast.success(t('common.success'))
      onChanged()
      await load()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t('common.error'))
    }
  }

  const cur = seller.currency
  const closing = num(st?.closingBalance)
  const preset = !from && !to ? 'all' : from === monthStart() && !to ? 'month' : 'custom'
  const presetBtn = (active: boolean) =>
    cn('min-h-10 rounded-lg px-3 text-sm font-medium', active ? 'bg-blue-600 text-white' : 'bg-gray-100 text-gray-700 dark:bg-gray-700 dark:text-gray-200')

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-2 sm:p-4">
      <div className="flex max-h-[95vh] w-full max-w-4xl flex-col overflow-hidden rounded-2xl bg-white shadow-xl dark:bg-gray-800">
        <div className="flex items-start justify-between gap-3 border-b border-gray-200 p-4 dark:border-gray-700">
          <div className="min-w-0">
            <h2 className="font-semibold text-gray-900 dark:text-white">{t('stock.statement.title')}</h2>
            <p className="truncate text-sm text-gray-500">
              {seller.name} · <span className="font-mono" dir="ltr">{seller.code}</span>{seller.phone ? ` · ${seller.phone}` : ''}
            </p>
          </div>
          <button type="button" onClick={onClose} className="rounded-lg p-2 text-gray-500 hover:bg-gray-100 dark:hover:bg-gray-700" aria-label={t('common.close')}>
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex flex-wrap items-end gap-2 border-b border-gray-200 p-4 dark:border-gray-700">
          <button type="button" className={presetBtn(preset === 'all')} onClick={() => { setFrom(''); setTo('') }}>{t('stock.statement.all')}</button>
          <button type="button" className={presetBtn(preset === 'month')} onClick={() => { setFrom(monthStart()); setTo('') }}>{t('stock.statement.thisMonth')}</button>
          <label className="text-xs text-gray-500">
            {t('stock.statement.from')}
            <input type="date" value={from} onChange={e => setFrom(e.target.value)} className={cn(INPUT_TOUCH, 'mt-1 w-40')} />
          </label>
          <label className="text-xs text-gray-500">
            {t('stock.statement.to')}
            <input type="date" value={to} onChange={e => setTo(e.target.value)} className={cn(INPUT_TOUCH, 'mt-1 w-40')} />
          </label>
        </div>

        <div className="flex-1 overflow-auto">
          {loading && !st ? (
            <p className="py-12 text-center text-sm text-gray-500">{t('common.loading')}</p>
          ) : st && (
            <table className="w-full min-w-[640px] text-sm">
              <thead className="sticky top-0 bg-gray-50 text-xs text-gray-500 dark:bg-gray-900">
                <tr>
                  <th className="p-2 text-start">{t('stock.statement.date')}</th>
                  <th className="p-2 text-start">{t('stock.statement.reference')}</th>
                  <th className="p-2 text-start">{t('stock.statement.description')}</th>
                  <th className="p-2 text-end">{t('stock.statement.debit')}</th>
                  <th className="p-2 text-end">{t('stock.statement.credit')}</th>
                  <th className="p-2 text-end">{t('stock.statement.balance')}</th>
                  <th className="w-10" />
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100 dark:divide-gray-700">
                <tr className="italic text-gray-500">
                  <td className="p-2" colSpan={5}>{t('stock.statement.broughtForward')}</td>
                  <td className="p-2 text-end font-medium" dir="ltr">{fmtMoney(st.openingBalance, cur)}</td>
                  <td />
                </tr>
                {st.rows.length === 0 && (
                  <tr><td colSpan={7} className="p-6 text-center text-gray-500">{t('stock.statement.empty')}</td></tr>
                )}
                {st.rows.map(r => (
                  <tr key={`${r.type}-${r.id}`} className="text-gray-800 dark:text-gray-200">
                    <td className="whitespace-nowrap p-2">{fmtDate(r.date)}</td>
                    <td className="whitespace-nowrap p-2 font-mono text-xs" dir="ltr">{r.reference}</td>
                    <td className="p-2">
                      <span className={cn('me-1 rounded px-1.5 py-0.5 text-[11px]',
                        r.type === 'invoice' ? 'bg-blue-100 text-blue-700 dark:bg-blue-900/40 dark:text-blue-200' : 'bg-green-100 text-green-700 dark:bg-green-900/40 dark:text-green-200')}>
                        {t(`stock.statement.types.${r.type}`)}
                      </span>
                      <span className="text-gray-500">{statementRowLabel(r, t)}</span>
                    </td>
                    <td className="whitespace-nowrap p-2 text-end" dir="ltr">{num(r.debit) ? fmtMoney(r.debit, cur) : ''}</td>
                    <td className="whitespace-nowrap p-2 text-end text-green-700 dark:text-green-400" dir="ltr">{num(r.credit) ? fmtMoney(r.credit, cur) : ''}</td>
                    <td className="whitespace-nowrap p-2 text-end font-medium" dir="ltr">{fmtMoney(r.balance, cur)}</td>
                    <td className="p-1 text-center">
                      {canWrite && r.type === 'payment' && (
                        <button type="button" onClick={() => void voidPayment(r.id, r.reference)} title={t('stock.payment.void')}
                          className="rounded-lg p-1.5 text-red-600 hover:bg-red-50 dark:hover:bg-red-900/20">
                          <Ban className="h-4 w-4" />
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
              <tfoot className="border-t-2 border-gray-300 font-semibold dark:border-gray-600">
                <tr>
                  <td className="p-2" colSpan={3}>{t('stock.statement.totals')}</td>
                  <td className="whitespace-nowrap p-2 text-end" dir="ltr">{fmtMoney(st.totalDebit, cur)}</td>
                  <td className="whitespace-nowrap p-2 text-end" dir="ltr">{fmtMoney(st.totalCredit, cur)}</td>
                  <td colSpan={2} />
                </tr>
              </tfoot>
            </table>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-3 border-t border-gray-200 p-4 dark:border-gray-700">
          <div className="me-auto">
            <p className="text-xs text-gray-500">{t('stock.statement.closing')}</p>
            <p className={cn('text-xl font-bold', closing > 0 ? 'text-red-600' : 'text-green-600')} dir="ltr">{fmtMoney(closing, cur)}</p>
          </div>
          {canWrite && (
            <button type="button" onClick={() => setPaying(true)}
              className="inline-flex min-h-11 items-center gap-2 rounded-lg bg-green-600 px-4 text-sm font-medium text-white hover:bg-green-700">
              <Wallet className="h-4 w-4" /> {t('stock.sellers.payment')}
            </button>
          )}
          <button type="button" disabled={!st}
            onClick={() => st && printStatement(st, { t, companyName: language === 'fr' ? companyNameFr || companyName : companyName, rtl: language === 'ar' })}
            className="inline-flex min-h-11 items-center gap-2 rounded-lg border border-gray-300 px-4 text-sm font-medium text-gray-700 hover:bg-gray-50 disabled:opacity-50 dark:border-gray-600 dark:text-gray-200">
            <Printer className="h-4 w-4" /> {t('stock.statement.print')}
          </button>
        </div>
      </div>

      {paying && st && (
        <PaymentDialog
          seller={seller}
          onClose={() => setPaying(false)}
          onSaved={() => { setPaying(false); onChanged(); void load() }}
        />
      )}
    </div>
  )
}
