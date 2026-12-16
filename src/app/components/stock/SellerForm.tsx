import { useState } from 'react'
import { X } from 'lucide-react'
import { useAppStore } from '../../../store/appStore'
import type { StockCustomer, StockCustomerInput } from '../../../types/stock'
import { FORM_GRID_2, INPUT_TOUCH, MODAL_BODY, MODAL_FOOTER, MODAL_SHELL, PRIMARY_CTA } from '../ui/responsive'

const labelCls = 'block text-xs font-medium text-gray-600 dark:text-gray-300 mb-1'

interface Props {
  initial?: StockCustomer
  onSave: (data: StockCustomerInput) => Promise<void>
  onCancel: () => void
}

export function SellerForm({ initial, onSave, onCancel }: Props) {
  const { t } = useAppStore()
  const [saving, setSaving] = useState(false)
  const [form, setForm] = useState<StockCustomerInput>({
    name: initial?.name ?? '',
    phone: initial?.phone ?? '',
    city: initial?.city ?? '',
    address: initial?.address ?? '',
    notes: initial?.notes ?? '',
    openingBalance: initial?.openingBalance ?? '',
  })
  const set = <K extends keyof StockCustomerInput>(k: K, v: StockCustomerInput[K]) => setForm(f => ({ ...f, [k]: v }))

  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    setSaving(true)
    try {
      const { openingBalance, ...rest } = form
      // Opening balance is fixed after creation (server enforces it too).
      await onSave(initial ? rest : { ...rest, openingBalance: openingBalance === '' ? 0 : openingBalance })
    } catch {
      /* parent shows the toast */
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
      <form onSubmit={submit} className={MODAL_SHELL}>
        <div className="flex items-center justify-between border-b border-gray-200 p-5 dark:border-gray-700">
          <h2 className="font-semibold text-gray-900 dark:text-white">
            {initial ? t('stock.sellers.edit') : t('stock.sellers.add')}
            {initial && <span className="ms-2 font-mono text-xs text-gray-500" dir="ltr">{initial.code}</span>}
          </h2>
          <button type="button" onClick={onCancel} className="rounded-lg p-2 text-gray-500 hover:bg-gray-100 dark:hover:bg-gray-700" aria-label={t('common.close')}>
            <X className="h-4 w-4" />
          </button>
        </div>
        <div className={MODAL_BODY}>
          <div className={FORM_GRID_2}>
            <div className="sm:col-span-2">
              <label className={labelCls}>{t('stock.sellers.name')} *</label>
              <input autoFocus required value={form.name} onChange={e => set('name', e.target.value)} className={INPUT_TOUCH} />
            </div>
            <div>
              <label className={labelCls}>{t('stock.sellers.phone')}</label>
              <input type="tel" value={form.phone} onChange={e => set('phone', e.target.value)} className={INPUT_TOUCH} />
            </div>
            <div>
              <label className={labelCls}>{t('stock.sellers.city')}</label>
              <input value={form.city} onChange={e => set('city', e.target.value)} className={INPUT_TOUCH} />
            </div>
          </div>
          <div>
            <label className={labelCls}>{t('stock.sellers.address')}</label>
            <input value={form.address} onChange={e => set('address', e.target.value)} className={INPUT_TOUCH} />
          </div>
          {!initial && (
            <div>
              <label className={labelCls}>{t('stock.sellers.openingBalance')}</label>
              <input type="number" step="0.01" value={form.openingBalance} onChange={e => set('openingBalance', e.target.value)} className={INPUT_TOUCH} />
              <p className="mt-1 text-xs text-gray-500">{t('stock.sellers.openingHint')}</p>
            </div>
          )}
          <div>
            <label className={labelCls}>{t('common.notes')}</label>
            <textarea rows={2} value={form.notes} onChange={e => set('notes', e.target.value)} className={INPUT_TOUCH} />
          </div>
        </div>
        <div className={MODAL_FOOTER}>
          <button type="button" onClick={onCancel} className="min-h-11 flex-1 rounded-lg border border-gray-300 px-3 py-2 text-sm dark:border-gray-600 dark:text-gray-200">
            {t('common.cancel')}
          </button>
          <button type="submit" disabled={saving} className={`${PRIMARY_CTA} flex-1 disabled:opacity-60`}>{t('common.save')}</button>
        </div>
      </form>
    </div>
  )
}
