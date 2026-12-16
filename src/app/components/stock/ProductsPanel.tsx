import { useMemo, useState } from 'react'
import { ArrowLeftRight, Package, Pencil, Plus, Search, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import { useAppStore } from '../../../store/appStore'
import { stockService } from '../../../services/stockService'
import type { StockItem, StockItemInput } from '../../../types/stock'
import { cn } from '../../utils/cn'
import { FILTER_INPUT, PRIMARY_CTA } from '../ui/responsive'
import { fmtMoney } from './format'
import { ProductForm } from './ProductForm'
import { StockMovementDialog } from './StockMovementDialog'

interface Props {
  items: StockItem[]
  onItemsChanged: () => Promise<void>
  onItemUpdated: (item: StockItem) => void
}

export function ProductsPanel({ items, onItemsChanged, onItemUpdated }: Props) {
  const { t } = useAppStore()
  const [search, setSearch] = useState('')
  const [lowOnly, setLowOnly] = useState(false)
  const [editing, setEditing] = useState<StockItem | null>(null)
  const [showForm, setShowForm] = useState(false)
  const [moving, setMoving] = useState<StockItem | null>(null)

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase()
    return items.filter(i =>
      (!lowOnly || i.isLowStock) &&
      (!q || [i.code, i.name, i.category, i.location].some(v => (v || '').toLowerCase().includes(q))),
    )
  }, [items, search, lowOnly])

  const save = async (data: StockItemInput) => {
    try {
      if (editing) await stockService.updateItem(editing.id, data)
      else await stockService.createItem(data)
      toast.success(t('common.success'))
      setShowForm(false)
      setEditing(null)
      await onItemsChanged()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t('common.error'))
      throw err
    }
  }

  const remove = async (item: StockItem) => {
    if (!confirm(`${item.code}: ${t('stock.products.confirmDelete')}`)) return
    try {
      await stockService.deleteItem(item.id)
      toast.success(t('common.success'))
      await onItemsChanged()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t('common.error'))
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <div className="relative min-w-48 flex-1">
          <Search className="absolute start-3 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400" />
          <input value={search} onChange={e => setSearch(e.target.value)} placeholder={t('stock.products.searchPlaceholder')} className={FILTER_INPUT} />
        </div>
        <label className="inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-lg border border-gray-300 px-3 text-sm text-gray-700 dark:border-gray-600 dark:text-gray-300">
          <input type="checkbox" checked={lowOnly} onChange={e => setLowOnly(e.target.checked)} className="h-4 w-4" />
          {t('stock.products.lowOnly')}
        </label>
        <button type="button" onClick={() => { setEditing(null); setShowForm(true) }} className={PRIMARY_CTA}>
          <Plus className="h-4 w-4" /> {t('stock.products.add')}
        </button>
      </div>

      {filtered.length === 0 ? (
        <div className="py-16 text-center text-gray-500">
          <Package className="mx-auto mb-3 h-12 w-12 opacity-40" />
          <p>{t('stock.products.empty')}</p>
        </div>
      ) : (
        <div className="overflow-hidden rounded-2xl border border-gray-200 bg-white dark:border-gray-700 dark:bg-gray-800">
          <table className="w-full text-sm">
            <thead className="hidden bg-gray-50 text-xs text-gray-500 dark:bg-gray-900/40 md:table-header-group">
              <tr>
                <th className="px-4 py-3 text-start font-medium">{t('stock.products.code')}</th>
                <th className="px-4 py-3 text-start font-medium">{t('stock.products.name')}</th>
                <th className="px-4 py-3 text-end font-medium">{t('stock.products.quantity')}</th>
                <th className="px-4 py-3 text-end font-medium">{t('stock.products.salePrice')}</th>
                <th className="px-4 py-3 text-end font-medium">{t('common.actions')}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100 dark:divide-gray-700">
              {filtered.map(i => (
                <tr key={i.id} className="flex flex-wrap items-center gap-x-4 px-4 py-3 md:table-row md:p-0">
                  <td className="font-mono font-semibold text-gray-900 dark:text-white md:px-4 md:py-3">{i.code}</td>
                  <td className="min-w-0 flex-1 text-gray-700 dark:text-gray-300 md:px-4 md:py-3">
                    <p className="truncate">{i.name}</p>
                    {(i.category || i.location) && (
                      <p className="truncate text-xs text-gray-400">{[i.category, i.location].filter(Boolean).join(' · ')}</p>
                    )}
                  </td>
                  <td className="md:px-4 md:py-3 md:text-end">
                    <span className={cn('inline-block rounded-full px-2.5 py-0.5 font-semibold',
                      i.quantity <= 0 ? 'bg-red-100 text-red-700 dark:bg-red-900/40 dark:text-red-300'
                        : i.isLowStock ? 'bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-200'
                          : 'bg-green-100 text-green-700 dark:bg-green-900/40 dark:text-green-300')}>
                      {i.quantity} {t(`stock.units.${i.unit}`)}
                    </span>
                  </td>
                  <td className="text-gray-700 dark:text-gray-300 md:px-4 md:py-3 md:text-end">{fmtMoney(i.salePrice, i.currency)}</td>
                  <td className="ms-auto md:px-4 md:py-3">
                    <div className="flex justify-end gap-1">
                      <button type="button" onClick={() => setMoving(i)} title={t('stock.products.adjust')}
                        className="inline-flex min-h-10 items-center gap-1 rounded-lg px-2.5 text-xs font-medium text-blue-600 hover:bg-blue-50 dark:hover:bg-blue-900/20">
                        <ArrowLeftRight className="h-4 w-4" /><span className="hidden sm:inline">{t('stock.products.adjust')}</span>
                      </button>
                      <button type="button" onClick={() => { setEditing(i); setShowForm(true) }} aria-label={t('common.edit')}
                        className="min-h-10 rounded-lg px-2.5 text-amber-600 hover:bg-amber-50 dark:hover:bg-amber-900/20">
                        <Pencil className="h-4 w-4" />
                      </button>
                      <button type="button" onClick={() => void remove(i)} aria-label={t('common.delete')}
                        className="min-h-10 rounded-lg px-2.5 text-red-600 hover:bg-red-50 dark:hover:bg-red-900/20">
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {showForm && (
        <ProductForm initial={editing ?? undefined} onSave={save} onCancel={() => { setShowForm(false); setEditing(null) }} />
      )}
      {moving && <StockMovementDialog item={moving} onClose={() => setMoving(null)} onChanged={onItemUpdated} />}
    </div>
  )
}
