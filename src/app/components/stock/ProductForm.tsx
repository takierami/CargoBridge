import { useState } from 'react'
import { X } from 'lucide-react'
import { useAppStore } from '../../../store/appStore'
import type { StockItem, StockItemInput, StockUnit } from '../../../types/stock'
import { FORM_GRID_2, INPUT_TOUCH, MODAL_BODY, MODAL_FOOTER, MODAL_SHELL, PRIMARY_CTA } from '../ui/responsive'

const UNITS: StockUnit[] = ['piece', 'pair', 'box', 'carton', 'kg', 'meter']
const labelCls = 'block text-xs font-medium text-gray-600 dark:text-gray-300 mb-1'

interface Props {
  initial?: StockItem
  onSave: (data: StockItemInput) => Promise<void>
  onCancel: () => void
}

export function ProductForm({ initial, onSave, onCancel }: Props) {
  const { t } = useAppStore()
  const [saving, setSaving] = useState(false)
  const [form, setForm] = useState<StockItemInput>({
    code: initial?.code ?? '',
    name: initial?.name ?? '',
    category: initial?.category ?? '',
    unit: initial?.unit ?? 'pair',
    minQuantity: initial?.minQuantity ?? 0,
    costPrice: initial?.costPrice ?? '',
    salePrice: initial?.salePrice ?? '',
    currency: initial?.currency ?? 'DZD',
    location: initial?.location ?? '',
    notes: initial?.notes ?? '',
    initialQuantity: 0,
  })

  const set = <K extends keyof StockItemInput>(k: K, v: StockItemInput[K]) =>
    setForm(f => ({ ...f, [k]: v }))

  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    setSaving(true)
    try {
      await onSave({
        ...form,
        costPrice: form.costPrice === '' ? 0 : form.costPrice,
        salePrice: form.salePrice === '' ? 0 : form.salePrice,
      })
    } catch {
      /* parent shows the toast; keep the form open */
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
      <form onSubmit={submit} className={MODAL_SHELL}>
        <div className="flex items-center justify-between border-b border-gray-200 p-5 dark:border-gray-700">
          <h2 className="font-semibold text-gray-900 dark:text-white">
            {initial ? t('stock.products.edit') : t('stock.products.add')}
          </h2>
          <button type="button" onClick={onCancel} className="rounded-lg p-2 text-gray-500 hover:bg-gray-100 dark:hover:bg-gray-700" aria-label={t('common.close')}>
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className={MODAL_BODY}>
          <div className={FORM_GRID_2}>
            <div>
              <label className={labelCls}>{t('stock.products.code')} *</label>
              <input autoFocus required value={form.code} onChange={e => set('code', e.target.value.toUpperCase())}
                className={`${INPUT_TOUCH} font-mono`} placeholder="SH-1042" />
            </div>
            <div>
              <label className={labelCls}>{t('stock.products.name')} *</label>
              <input required value={form.name} onChange={e => set('name', e.target.value)} className={INPUT_TOUCH} />
            </div>
            <div>
              <label className={labelCls}>{t('stock.products.salePrice')}</label>
              <input type="number" min="0" step="0.01" value={form.salePrice} onChange={e => set('salePrice', e.target.value)} className={INPUT_TOUCH} />
            </div>
            <div>
              <label className={labelCls}>{t('stock.products.costPrice')}</label>
              <input type="number" min="0" step="0.01" value={form.costPrice} onChange={e => set('costPrice', e.target.value)} className={INPUT_TOUCH} />
            </div>
            {!initial && (
              <div>
                <label className={labelCls}>{t('stock.products.initialQuantity')}</label>
                <input type="number" min="0" step="1" value={form.initialQuantity}
                  onChange={e => set('initialQuantity', Math.max(0, parseInt(e.target.value || '0', 10)))} className={INPUT_TOUCH} />
              </div>
            )}
            <div>
              <label className={labelCls}>{t('stock.products.minQuantity')}</label>
              <input type="number" min="0" step="1" value={form.minQuantity}
                onChange={e => set('minQuantity', Math.max(0, parseInt(e.target.value || '0', 10)))} className={INPUT_TOUCH} />
            </div>
            <div>
              <label className={labelCls}>{t('stock.products.unit')}</label>
              <select value={form.unit} onChange={e => set('unit', e.target.value as StockUnit)} className={INPUT_TOUCH}>
                {UNITS.map(u => <option key={u} value={u}>{t(`stock.units.${u}`)}</option>)}
              </select>
            </div>
            <div>
              <label className={labelCls}>{t('stock.products.category')}</label>
              <input value={form.category} onChange={e => set('category', e.target.value)} className={INPUT_TOUCH} />
            </div>
            <div>
              <label className={labelCls}>{t('stock.products.location')}</label>
              <input value={form.location} onChange={e => set('location', e.target.value)} className={INPUT_TOUCH} />
            </div>
            <div>
              <label className={labelCls}>{t('stock.products.currency')}</label>
              <input value={form.currency} maxLength={8} onChange={e => set('currency', e.target.value.toUpperCase())} className={INPUT_TOUCH} />
            </div>
          </div>
          <div>
            <label className={labelCls}>{t('common.notes')}</label>
            <textarea rows={2} value={form.notes} onChange={e => set('notes', e.target.value)} className={INPUT_TOUCH} />
          </div>
        </div>

        <div className={MODAL_FOOTER}>
          <button type="button" onClick={onCancel} className="min-h-11 flex-1 rounded-lg border border-gray-300 px-3 py-2 text-sm dark:border-gray-600 dark:text-gray-200">
            {t('common.cancel')}
          </button>
          <button type="submit" disabled={saving} className={`${PRIMARY_CTA} flex-1 disabled:opacity-60`}>
            {t('common.save')}
          </button>
        </div>
      </form>
    </div>
  )
}
