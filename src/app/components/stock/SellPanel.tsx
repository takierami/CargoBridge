import { useMemo, useRef, useState } from 'react'
import { Minus, Plus, ScanLine, Trash2, X } from 'lucide-react'
import { toast } from 'sonner'
import { useAppStore } from '../../../store/appStore'
import { stockService } from '../../../services/stockService'
import type { Agent } from '../../../types'
import type { SalesInvoice, StockCustomer, StockItem } from '../../../types/stock'
import { cn } from '../../utils/cn'
import { INPUT_TOUCH, PRIMARY_CTA } from '../ui/responsive'
import { fmtMoney, localToday, num } from './format'

interface CartLine {
  item: StockItem
  quantity: number
  unitPrice: string
}

interface Props {
  items: StockItem[]
  agents: Agent[]
  invoices: SalesInvoice[]
  sellers: StockCustomer[]
  onCreated: (invoice: SalesInvoice) => void
}

const labelCls = 'block text-xs font-medium text-gray-600 dark:text-gray-300 mb-1'

export function SellPanel({ items, agents, invoices, sellers, onCreated }: Props) {
  const { t } = useAppStore()
  const searchRef = useRef<HTMLInputElement>(null)
  const [query, setQuery] = useState('')
  const [cart, setCart] = useState<CartLine[]>([])
  const [customerName, setCustomerName] = useState('')
  const [customerPhone, setCustomerPhone] = useState('')
  const [saveAsSeller, setSaveAsSeller] = useState(false)
  const [agentId, setAgentId] = useState('')
  const [discount, setDiscount] = useState('')
  const [paid, setPaid] = useState('')
  const [busy, setBusy] = useState(false)

  const q = query.trim().toLowerCase()
  const matches = useMemo(
    () => (q ? items.filter(i => i.code.toLowerCase().includes(q) || i.name.toLowerCase().includes(q)).slice(0, 8) : []),
    [items, q],
  )

  // Walk-in buyers from previous invoices (no account): name -> latest phone
  const knownCustomers = useMemo(() => {
    const map = new Map<string, string>()
    for (const inv of invoices) if (!inv.customer && !map.has(inv.customerName)) map.set(inv.customerName, inv.customerPhone)
    return map
  }, [invoices])

  // Seller accounts are picked by name, or by code when two sellers share a name.
  const sellerOptions = useMemo(() => {
    const counts = new Map<string, number>()
    for (const s of sellers) counts.set(s.name.toLowerCase(), (counts.get(s.name.toLowerCase()) ?? 0) + 1)
    return sellers.map(s => ({ seller: s, value: counts.get(s.name.toLowerCase())! > 1 ? s.code : s.name }))
  }, [sellers])
  const typed = customerName.trim().toLowerCase()
  const linked = typed
    ? sellerOptions.find(o => o.value.toLowerCase() === typed || o.seller.code.toLowerCase() === typed)?.seller
    : undefined

  const currency = cart[0]?.item.currency || 'DZD'
  const subtotal = cart.reduce((s, l) => s + l.quantity * num(l.unitPrice), 0)
  const total = Math.max(0, subtotal - num(discount))
  const balance = total - num(paid)

  const focusSearch = () => requestAnimationFrame(() => searchRef.current?.focus())
  // After a rejected code, select it so the next scan/typing replaces it instead of appending.
  const selectSearch = () => requestAnimationFrame(() => searchRef.current?.select())

  const addItem = (item: StockItem) => {
    if (item.quantity <= 0) {
      toast.error(`${item.code}: ${t('stock.outOfStock')}`)
      selectSearch()
      return
    }
    setCart(c => {
      const existing = c.find(l => l.item.id === item.id)
      if (existing) return c.map(l => (l.item.id === item.id ? { ...l, quantity: l.quantity + 1 } : l))
      return [...c, { item, quantity: 1, unitPrice: String(num(item.salePrice)) }]
    })
    setQuery('')
    focusSearch()
  }

  const onSearchKey = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key !== 'Enter') return
    e.preventDefault()
    if (!q) return
    const exact = items.find(i => i.code.toLowerCase() === q)
    if (exact) return addItem(exact)
    if (matches.length === 1) return addItem(matches[0])
    if (matches.length === 0) {
      toast.error(t('stock.notFound'))
      selectSearch()
    }
  }

  const updateLine = (id: string, patch: Partial<CartLine>) =>
    setCart(c => c.map(l => (l.item.id === id ? { ...l, ...patch } : l)))

  const resetForm = () => {
    setCart([])
    setCustomerName('')
    setCustomerPhone('')
    setSaveAsSeller(false)
    setAgentId('')
    setDiscount('')
    setPaid('')
    focusSearch()
  }

  const submit = async () => {
    if (!customerName.trim()) {
      toast.error(t('stock.nameRequired'))
      return
    }
    setBusy(true)
    try {
      const invoice = await stockService.createInvoice({
        customerName: linked ? linked.name : customerName.trim(),
        customerPhone: customerPhone.trim(),
        customer: linked?.id ?? null,
        saveCustomer: !linked && saveAsSeller,
        agentId: agentId || null,
        invoiceDate: localToday(),
        currency,
        discount: num(discount),
        amountPaid: num(paid),
        lines: cart.map(l => ({ itemId: l.item.id, quantity: l.quantity, unitPrice: num(l.unitPrice) })),
      })
      toast.success(t('stock.invoiceCreated', { n: invoice.invoiceNumber }))
      resetForm()
      onCreated(invoice)
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t('common.error'))
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="grid gap-4 lg:grid-cols-5">
      {/* Left: search + current invoice lines */}
      <div className="space-y-4 lg:col-span-3">
        <div className="relative">
          <ScanLine className="pointer-events-none absolute start-4 top-1/2 h-5 w-5 -translate-y-1/2 text-blue-500" />
          <input
            ref={searchRef}
            autoFocus
            value={query}
            onChange={e => setQuery(e.target.value)}
            onKeyDown={onSearchKey}
            placeholder={t('stock.scanPlaceholder')}
            className="w-full rounded-xl border-2 border-blue-200 bg-white py-4 ps-12 pe-4 text-lg font-medium text-gray-900 shadow-sm focus:border-blue-500 focus:outline-none dark:border-blue-900 dark:bg-gray-800 dark:text-white"
            aria-label={t('stock.scanPlaceholder')}
          />
          {matches.length > 0 && (
            <ul className="absolute inset-x-0 top-full z-20 mt-1 max-h-80 overflow-y-auto rounded-xl border border-gray-200 bg-white shadow-xl dark:border-gray-700 dark:bg-gray-800">
              {matches.map(m => (
                <li key={m.id}>
                  <button type="button" onClick={() => addItem(m)}
                    className="flex w-full items-center justify-between gap-3 px-4 py-3 text-start hover:bg-blue-50 dark:hover:bg-gray-700">
                    <span className="flex min-w-0 flex-col">
                      <span className="font-mono font-semibold text-gray-900 dark:text-white" dir="ltr">{m.code}</span>
                      <span className="truncate text-sm text-gray-500">{m.name}</span>
                    </span>
                    <span className="shrink-0 text-end text-sm">
                      <span className={cn('block font-semibold', m.quantity <= 0 ? 'text-red-600' : m.isLowStock ? 'text-amber-600' : 'text-green-600')}>
                        {m.quantity <= 0 ? t('stock.outOfStock') : `${t('stock.available')}: ${m.quantity}`}
                      </span>
                      <span className="text-gray-500">{fmtMoney(m.salePrice, m.currency)}</span>
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>

        <div className="rounded-2xl border border-gray-200 bg-white dark:border-gray-700 dark:bg-gray-800">
          <div className="flex items-center justify-between border-b border-gray-100 px-4 py-3 dark:border-gray-700">
            <h2 className="font-semibold text-gray-900 dark:text-white">{t('stock.cart.title')}</h2>
            {cart.length > 0 && (
              <button type="button" onClick={() => setCart([])} className="inline-flex items-center gap-1 text-xs text-gray-500 hover:text-red-600">
                <X className="h-3 w-3" /> {t('stock.cart.clear')}
              </button>
            )}
          </div>
          {cart.length === 0 ? (
            <p className="px-4 py-10 text-center text-sm text-gray-500">{t('stock.cart.empty')}</p>
          ) : (
            <ul className="divide-y divide-gray-100 dark:divide-gray-700">
              {cart.map(l => {
                const over = l.quantity > l.item.quantity
                return (
                  <li key={l.item.id} className="flex flex-wrap items-center gap-3 px-4 py-3">
                    <div className="min-w-0 flex-1 basis-40">
                      <p className="font-mono font-semibold text-gray-900 dark:text-white">{l.item.code}</p>
                      <p className="truncate text-xs text-gray-500">{l.item.name}</p>
                      {over && <p className="text-xs font-medium text-red-600">{t('stock.cart.exceeds', { n: l.item.quantity })}</p>}
                    </div>
                    <div className="flex items-center rounded-lg border border-gray-300 dark:border-gray-600">
                      <button type="button" aria-label="-" onClick={() => updateLine(l.item.id, { quantity: Math.max(1, l.quantity - 1) })}
                        className="flex h-10 w-10 items-center justify-center text-gray-600 dark:text-gray-300"><Minus className="h-4 w-4" /></button>
                      <input type="number" min="1" value={l.quantity} aria-label={t('stock.cart.qty')}
                        onChange={e => updateLine(l.item.id, { quantity: Math.max(1, parseInt(e.target.value || '1', 10)) })}
                        className={cn('h-10 w-14 border-x border-gray-300 bg-transparent text-center text-base dark:border-gray-600 dark:text-white', over && 'text-red-600')} />
                      <button type="button" aria-label="+" onClick={() => updateLine(l.item.id, { quantity: l.quantity + 1 })}
                        className="flex h-10 w-10 items-center justify-center text-gray-600 dark:text-gray-300"><Plus className="h-4 w-4" /></button>
                    </div>
                    <input type="number" min="0" step="0.01" value={l.unitPrice} aria-label={t('stock.cart.price')}
                      onChange={e => updateLine(l.item.id, { unitPrice: e.target.value })}
                      className="h-10 w-28 rounded-lg border border-gray-300 bg-white px-2 text-end text-base dark:border-gray-600 dark:bg-gray-700 dark:text-white sm:text-sm" />
                    <p className="w-32 text-end font-semibold text-gray-900 dark:text-white">{fmtMoney(l.quantity * num(l.unitPrice), l.item.currency)}</p>
                    <button type="button" onClick={() => setCart(c => c.filter(x => x.item.id !== l.item.id))}
                      className="rounded-lg p-2 text-gray-400 hover:bg-red-50 hover:text-red-600 dark:hover:bg-red-900/20" aria-label={t('common.delete')}>
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </li>
                )
              })}
            </ul>
          )}
        </div>
      </div>

      {/* Right: seller, agent, totals */}
      <div className="space-y-4 lg:col-span-2">
        <div className="space-y-3 rounded-2xl border border-gray-200 bg-white p-4 dark:border-gray-700 dark:bg-gray-800">
          <h2 className="font-semibold text-gray-900 dark:text-white">{t('stock.seller.title')}</h2>
          <div>
            <label className={labelCls}>{t('stock.seller.name')} *</label>
            <input list="stock-known-customers" value={customerName}
              onChange={e => {
                const v = e.target.value
                setCustomerName(v)
                const match = sellerOptions.find(o => o.value.toLowerCase() === v.trim().toLowerCase())?.seller
                const phone = match ? match.phone : knownCustomers.get(v)
                if (phone && !customerPhone) setCustomerPhone(phone)
              }}
              className={INPUT_TOUCH} />
            <datalist id="stock-known-customers">
              {sellerOptions.map(o => <option key={o.seller.id} value={o.value}>{`${o.seller.code}${o.seller.city ? ` · ${o.seller.city}` : ''}`}</option>)}
              {[...knownCustomers.keys()].filter(n => !sellerOptions.some(o => o.value === n)).map(n => <option key={`w-${n}`} value={n} />)}
            </datalist>
            {linked ? (
              <div className="mt-2 rounded-lg bg-blue-50 p-2.5 text-sm dark:bg-blue-900/20">
                <p className="flex items-center justify-between gap-2">
                  <span className="text-blue-800 dark:text-blue-200">{t('stock.sellers.account')} <span className="font-mono" dir="ltr">{linked.code}</span></span>
                  <span className={cn('font-semibold', num(linked.balance) > 0 ? 'text-red-600' : 'text-green-600')} dir="ltr">
                    {fmtMoney(linked.balance ?? 0, linked.currency)}
                  </span>
                </p>
                {cart.length > 0 && (
                  <p className="mt-1 flex justify-between text-xs text-gray-600 dark:text-gray-300">
                    <span>{t('stock.sellers.afterInvoice')}</span>
                    <b dir="ltr">{fmtMoney(num(linked.balance) + balance, linked.currency)}</b>
                  </p>
                )}
              </div>
            ) : typed ? (
              <label className="mt-2 flex cursor-pointer items-center gap-2 text-sm text-gray-700 dark:text-gray-300">
                <input type="checkbox" checked={saveAsSeller} onChange={e => setSaveAsSeller(e.target.checked)} className="h-4 w-4" />
                {t('stock.sellers.saveAsSeller')}
              </label>
            ) : null}
          </div>
          <div>
            <label className={labelCls}>{t('stock.seller.phone')}</label>
            <input type="tel" value={customerPhone} onChange={e => setCustomerPhone(e.target.value)} className={INPUT_TOUCH} />
          </div>
          <div>
            <label className={labelCls}>{t('stock.seller.agent')}</label>
            <select value={agentId} onChange={e => setAgentId(e.target.value)} className={INPUT_TOUCH}>
              <option value="">{t('stock.seller.noAgent')}</option>
              {agents.map(a => <option key={a.id} value={a.id}>{a.code ? `${a.code} · ` : ''}{a.name}</option>)}
            </select>
          </div>
        </div>

        <div className="space-y-3 rounded-2xl border border-gray-200 bg-white p-4 dark:border-gray-700 dark:bg-gray-800">
          <div className="flex justify-between text-sm text-gray-600 dark:text-gray-300">
            <span>{t('stock.subtotal')}</span><span>{fmtMoney(subtotal, currency)}</span>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className={labelCls}>{t('stock.discount')}</label>
              <input type="number" min="0" step="0.01" value={discount} onChange={e => setDiscount(e.target.value)} className={INPUT_TOUCH} />
            </div>
            <div>
              <label className={labelCls}>{t('stock.paid')}</label>
              <input type="number" min="0" step="0.01" value={paid} onChange={e => setPaid(e.target.value)} className={INPUT_TOUCH} />
            </div>
          </div>
          <div className="flex items-end justify-between border-t border-gray-100 pt-3 dark:border-gray-700">
            <span className="font-semibold text-gray-900 dark:text-white">{t('stock.total')}</span>
            <span className="text-2xl font-bold text-gray-900 dark:text-white">{fmtMoney(total, currency)}</span>
          </div>
          {num(paid) > 0 && (
            <div className="flex justify-between text-sm">
              <span className="text-gray-600 dark:text-gray-300">{t('stock.balance')}</span>
              <span className={cn('font-semibold', balance > 0 ? 'text-amber-600' : 'text-green-600')}>{fmtMoney(balance, currency)}</span>
            </div>
          )}
          <button type="button" onClick={() => void submit()} disabled={busy || cart.length === 0}
            className={`${PRIMARY_CTA} w-full py-3 text-base disabled:opacity-50`}>
            {busy ? t('stock.creating') : t('stock.createInvoice')}
          </button>
        </div>
      </div>
    </div>
  )
}
