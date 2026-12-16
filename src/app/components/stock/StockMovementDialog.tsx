import { useEffect, useState } from 'react'
import { X } from 'lucide-react'
import { toast } from 'sonner'
import { useAppStore } from '../../../store/appStore'
import { stockService } from '../../../services/stockService'
import type { StockAdjustMode, StockItem, StockMovement } from '../../../types/stock'
import { cn } from '../../utils/cn'
import { INPUT_TOUCH, MODAL_BODY, MODAL_SHELL, PRIMARY_CTA } from '../ui/responsive'
import { fmtDate } from './format'

interface Props {
  item: StockItem
  onClose: () => void
  onChanged: (item: StockItem) => void
}

const MODES: StockAdjustMode[] = ['in', 'out', 'set']

/** Stock in / out / physical count, plus the item's movement history. */
export function StockMovementDialog({ item, onClose, onChanged }: Props) {
  const { t } = useAppStore()
  const [current, setCurrent] = useState(item)
  const [mode, setMode] = useState<StockAdjustMode>('in')
  const [qty, setQty] = useState('')
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  const [history, setHistory] = useState<StockMovement[] | null>(null)

  useEffect(() => {
    stockService.movements(item.id).then(setHistory).catch(() => setHistory([]))
  }, [item.id])

  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    const n = parseInt(qty, 10)
    if (!Number.isFinite(n)) return
    setBusy(true)
    try {
      const res = await stockService.adjust(current.id, mode, n, note)
      setCurrent(res.item)
      setHistory(h => [res.movement, ...(h ?? [])])
      setQty('')
      setNote('')
      onChanged(res.item)
      toast.success(t('common.success'))
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t('common.error'))
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
      <div className={MODAL_SHELL}>
        <div className="flex items-start justify-between border-b border-gray-200 p-5 dark:border-gray-700">
          <div className="min-w-0">
            <h2 className="font-semibold text-gray-900 dark:text-white">{t('stock.adjust.title')}</h2>
            <p className="truncate text-sm text-gray-500"><span className="font-mono">{current.code}</span> · {current.name}</p>
          </div>
          <button type="button" onClick={onClose} className="rounded-lg p-2 text-gray-500 hover:bg-gray-100 dark:hover:bg-gray-700" aria-label={t('common.close')}>
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className={MODAL_BODY}>
          <div className="rounded-xl bg-gray-50 p-4 text-center dark:bg-gray-900/40">
            <p className="text-xs text-gray-500">{t('stock.adjust.current')}</p>
            <p className="text-3xl font-bold text-gray-900 dark:text-white">{current.quantity}</p>
          </div>

          <form onSubmit={submit} className="space-y-3">
            <div className="grid grid-cols-3 gap-1 rounded-lg bg-gray-100 p-1 dark:bg-gray-900/50">
              {MODES.map(m => (
                <button key={m} type="button" onClick={() => setMode(m)}
                  className={cn('min-h-10 rounded-md text-xs font-medium sm:text-sm',
                    mode === m ? 'bg-white text-blue-700 shadow dark:bg-gray-700 dark:text-white' : 'text-gray-600 dark:text-gray-400')}>
                  {t(`stock.adjust.modes.${m}`)}
                </button>
              ))}
            </div>
            <input type="number" min="0" step="1" required autoFocus value={qty} onChange={e => setQty(e.target.value)}
              placeholder={mode === 'set' ? t('stock.adjust.countedQuantity') : t('stock.adjust.quantity')} className={INPUT_TOUCH} />
            <input value={note} maxLength={255} onChange={e => setNote(e.target.value)} placeholder={t('stock.adjust.note')} className={INPUT_TOUCH} />
            <button type="submit" disabled={busy || qty === ''} className={`${PRIMARY_CTA} w-full disabled:opacity-60`}>
              {t('stock.adjust.apply')}
            </button>
          </form>

          <div>
            <h3 className="mb-2 text-sm font-semibold text-gray-700 dark:text-gray-300">{t('stock.products.history')}</h3>
            {history === null ? (
              <p className="text-sm text-gray-400">{t('common.loading')}</p>
            ) : history.length === 0 ? (
              <p className="text-sm text-gray-400">{t('common.noData')}</p>
            ) : (
              <ul className="divide-y divide-gray-100 text-sm dark:divide-gray-700">
                {history.map(m => (
                  <li key={m.id} className="flex items-center justify-between gap-2 py-2">
                    <div className="min-w-0">
                      <p className="font-medium text-gray-800 dark:text-gray-200">
                        {t(`stock.movementTypes.${m.movementType}`)}
                        {m.invoiceNumber && <span className="ms-1 font-mono text-xs text-gray-500">{m.invoiceNumber}</span>}
                      </p>
                      <p className="truncate text-xs text-gray-500">{fmtDate(m.createdAt)}{m.userName ? ` · ${m.userName}` : ''}{m.note && !m.invoiceNumber ? ` · ${m.note}` : ''}</p>
                    </div>
                    <div className="text-end">
                      <p className={cn('font-mono font-semibold', m.quantity > 0 ? 'text-green-600' : 'text-red-600')}>
                        {m.quantity > 0 ? `+${m.quantity}` : m.quantity}
                      </p>
                      <p className="text-xs text-gray-400">= {m.balanceAfter}</p>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      </div>
    </div>
  )
}
