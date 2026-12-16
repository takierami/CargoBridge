import { useCallback, useEffect, useMemo, useState } from 'react'
import { useSearchParams } from 'react-router'
import { AlertTriangle, Boxes, FileText, Package, ShoppingCart, TrendingUp } from 'lucide-react'
import { toast } from 'sonner'
import { useAppStore } from '../../../store/appStore'
import { stockService } from '../../../services/stockService'
import type { SalesInvoice, StockItem } from '../../../types/stock'
import { cn } from '../../utils/cn'
import { PAGE_TITLE } from '../ui/responsive'
import { fmtMoney, localToday, num } from '../stock/format'
import { InvoicesPanel } from '../stock/InvoicesPanel'
import { printInvoice } from '../stock/printInvoice'
import { ProductsPanel } from '../stock/ProductsPanel'
import { SellPanel } from '../stock/SellPanel'

type Tab = 'sell' | 'products' | 'invoices'
const TABS: { id: Tab; icon: typeof ShoppingCart }[] = [
  { id: 'sell', icon: ShoppingCart },
  { id: 'products', icon: Package },
  { id: 'invoices', icon: FileText },
]

export function Stock() {
  const { t, language, agents, companyName, companyNameFr } = useAppStore()
  const [params, setParams] = useSearchParams()
  const tab = (TABS.some(x => x.id === params.get('tab')) ? params.get('tab') : 'sell') as Tab
  const [items, setItems] = useState<StockItem[]>([])
  const [invoices, setInvoices] = useState<SalesInvoice[]>([])
  const [loading, setLoading] = useState(true)

  const loadItems = useCallback(async () => setItems(await stockService.listItems()), [])
  const loadInvoices = useCallback(async () => setInvoices(await stockService.listInvoices()), [])

  useEffect(() => {
    Promise.all([loadItems(), loadInvoices()])
      .catch(err => toast.error(err instanceof Error ? err.message : t('common.error')))
      .finally(() => setLoading(false))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loadItems, loadInvoices])

  const activeAgents = useMemo(
    () => agents.filter(a => (a.employmentStatus ?? 'active') !== 'inactive'),
    [agents],
  )

  const stats = useMemo(() => {
    const today = localToday()
    const todays = invoices.filter(i => i.status === 'issued' && i.invoiceDate === today)
    return {
      products: items.length,
      units: items.reduce((s, i) => s + i.quantity, 0),
      low: items.filter(i => i.isLowStock).length,
      today: todays.reduce((s, i) => s + num(i.total), 0),
      currency: todays[0]?.currency || items[0]?.currency || 'DZD',
    }
  }, [items, invoices])

  const print = (inv: SalesInvoice) =>
    printInvoice(inv, {
      t,
      companyName: language === 'fr' ? companyNameFr || companyName : companyName,
      rtl: language === 'ar',
    })

  const setTab = (next: Tab) => {
    const p = new URLSearchParams(params)
    p.set('tab', next)
    setParams(p, { replace: true })
  }

  const statCards = [
    { label: t('stock.stats.products'), value: String(stats.products), icon: Boxes, cls: 'text-blue-600' },
    { label: t('stock.stats.units'), value: stats.units.toLocaleString('fr-DZ'), icon: Package, cls: 'text-indigo-600' },
    { label: t('stock.stats.lowStock'), value: String(stats.low), icon: AlertTriangle, cls: stats.low ? 'text-amber-600' : 'text-gray-400' },
    { label: t('stock.stats.todaySales'), value: fmtMoney(stats.today, stats.currency), icon: TrendingUp, cls: 'text-green-600' },
  ]

  return (
    <div className="space-y-5 p-4 lg:p-6">
      <div>
        <h1 className={PAGE_TITLE}>{t('stock.title')}</h1>
        <p className="text-sm text-gray-500 dark:text-gray-400">{t('stock.subtitle')}</p>
      </div>

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {statCards.map(({ label, value, icon: Icon, cls }) => (
          <div key={label} className="flex items-center gap-3 rounded-2xl border border-gray-200 bg-white p-4 dark:border-gray-700 dark:bg-gray-800">
            <Icon className={cn('h-6 w-6 shrink-0', cls)} />
            <div className="min-w-0">
              <p className="truncate text-lg font-bold text-gray-900 dark:text-white">{value}</p>
              <p className="truncate text-xs text-gray-500">{label}</p>
            </div>
          </div>
        ))}
      </div>

      <div role="tablist" className="inline-flex w-full gap-1 rounded-xl bg-gray-100 p-1 dark:bg-gray-800 sm:w-auto">
        {TABS.map(({ id, icon: Icon }) => (
          <button key={id} role="tab" aria-selected={tab === id} type="button" onClick={() => setTab(id)}
            className={cn('inline-flex min-h-11 flex-1 items-center justify-center gap-2 rounded-lg px-4 text-sm font-medium transition-colors sm:flex-none',
              tab === id ? 'bg-white text-blue-700 shadow dark:bg-gray-700 dark:text-white' : 'text-gray-600 hover:text-gray-900 dark:text-gray-400')}>
            <Icon className="h-4 w-4" /> {t(`stock.tabs.${id}`)}
          </button>
        ))}
      </div>

      {loading ? (
        <p className="py-16 text-center text-sm text-gray-500">{t('common.loading')}</p>
      ) : tab === 'sell' ? (
        <SellPanel
          items={items}
          agents={activeAgents}
          invoices={invoices}
          onCreated={inv => {
            print(inv)
            void Promise.all([loadItems(), loadInvoices()])
          }}
        />
      ) : tab === 'products' ? (
        <ProductsPanel
          items={items}
          onItemsChanged={loadItems}
          onItemUpdated={updated => setItems(list => list.map(i => (i.id === updated.id ? updated : i)))}
        />
      ) : (
        <InvoicesPanel
          invoices={invoices}
          agents={agents}
          initialAgentId={params.get('agent') || 'all'}
          onPrint={print}
          onChanged={async () => { await Promise.all([loadItems(), loadInvoices()]) }}
        />
      )}
    </div>
  )
}
