import { useState } from 'react'
import { X } from 'lucide-react'
import { toast } from 'sonner'
import { useAppStore } from '../../../store/appStore'
import { stockService } from '../../../services/stockService'
import type { PaymentMethod, StockCustomer } from '../../../types/stock'
import { cn } from '../../utils/cn'
import { INPUT_TOUCH, MODAL_BODY, MODAL_FOOTER, MODAL_SHELL, PRIMARY_CTA } from '../ui/responsive'
import { fmtMoney, localToday, num } from './format'

const METHODS: PaymentMethod[] = ['cash', 'transfer', 'cheque', 'other']
const labelCls = 'block text-xs font-medium text-gray-600 dark:text-gray-300 mb-1'

interface Props {
  seller: StockCustomer
  onClose: () => void
  onSaved: () => void
}

/** Money received on a seller's account. Amount defaults to what they currently owe. */
export function PaymentDialog({ seller, onClose, onSaved }: Props) {
  const { t } = useAppStore()
  const owed = num(seller.balance)
  const [amount, setAmount] = useState(owed > 0 ? String(owed) : '')
  const [date, setDate] = useState(localToday())
  const [method, setMethod] = useState<PaymentMethod>('cash')
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  const after = owed - num(amount)

  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (num(amount) <= 0) return
    setBusy(true)
    try {
      await stockService.recordPayment({ customer: seller.id, amount: num(amount), paymentDate: date, method, note })
      toast.success(t('common.success'))
      onSaved()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t('common.error'))
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/50 p-4">
      <form onSubmit={submit} className={MODAL_SHELL}>
        <div className="flex items-start justify-between border-b border-gray-200 p-5 dark:border-gray-700">
          <div className="min-w-0">
            <h2 className="font-semibold text-gray-900 dark:text-white">{t('stock.payment.title')}</h2>
            <p className="truncate text-sm text-gray-500">{seller.name} · <span className="font-mono" dir="ltr">{seller.code}</span></p>
          </div>
          <button type="button" onClick={onClose} className="rounded-lg p-2 text-gray-500 hover:bg-gray-100 dark:hover:bg-gray-700" aria-label={t('common.close')}>
            <X className="h-4 w-4" />
          </button>
        </div>
        <div className={MODAL_BODY}>
          <div className="flex items-center justify-between rounded-xl bg-gray-50 p-4 dark:bg-gray-900/40">
            <span className="text-sm text-gray-500">{t('stock.sellers.currentBalance')}</span>
            <span className={cn('text-xl font-bold', owed > 0 ? 'text-red-600' : 'text-green-600')}>{fmtMoney(owed, seller.currency)}</span>
          </div>
          <div>
            <label className={labelCls}>{t('stock.payment.amount')} *</label>
            <input type="number" min="0.01" step="0.01" required autoFocus value={amount} onChange={e => setAmount(e.target.value)}
              className={`${INPUT_TOUCH} text-lg font-semibold`} />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className={labelCls}>{t('stock.payment.date')}</label>
              <input type="date" required value={date} max={localToday()} onChange={e => setDate(e.target.value)} className={INPUT_TOUCH} />
            </div>
            <div>
              <label className={labelCls}>{t('stock.payment.method')}</label>
              <select value={method} onChange={e => setMethod(e.target.value as PaymentMethod)} className={INPUT_TOUCH}>
                {METHODS.map(m => <option key={m} value={m}>{t(`stock.payment.methods.${m}`)}</option>)}
              </select>
            </div>
          </div>
          <input value={note} maxLength={255} onChange={e => setNote(e.target.value)} placeholder={t('stock.payment.note')} className={INPUT_TOUCH} />
          {num(amount) > 0 && (
            <div className="flex justify-between text-sm">
              <span className="text-gray-600 dark:text-gray-300">{t('stock.payment.afterPayment')}</span>
              <span className={cn('font-semibold', after > 0 ? 'text-amber-600' : 'text-green-600')}>{fmtMoney(after, seller.currency)}</span>
            </div>
          )}
        </div>
        <div className={MODAL_FOOTER}>
          <button type="button" onClick={onClose} className="min-h-11 flex-1 rounded-lg border border-gray-300 px-3 py-2 text-sm dark:border-gray-600 dark:text-gray-200">
            {t('common.cancel')}
          </button>
          <button type="submit" disabled={busy || num(amount) <= 0} className={`${PRIMARY_CTA} flex-1 disabled:opacity-60`}>{t('stock.payment.save')}</button>
        </div>
      </form>
    </div>
  )
}
