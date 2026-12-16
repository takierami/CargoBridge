import { useCallback, useEffect, useMemo, useState } from 'react'
import { useSearchParams } from 'react-router'
import { AlertTriangle, Boxes, FileText, HandCoins, Package, ShoppingCart, TrendingUp, Users } from 'lucide-react'
import { toast } from 'sonner'
import { useAppStore } from '../../../store/appStore'
import { stockService } from '../../../services/stockService'
import type { SalesInvoice, StockCustomer, StockItem } from '../../../types/stock'
import { canWriteDomain } from '../../../lib/roles'
import { cn } from '../../utils/cn'
import { PAGE_TITLE } from '../ui/responsive'
import { fmtMoney, localToday, num } from '../stock/format'
import { InvoicesPanel } from '../stock/InvoicesPanel'
import { printInvoice } from '../stock/printInvoice'
import { ProductsPanel } from '../stock/ProductsPanel'
import { SellersPanel } from '../stock/SellersPanel'
import { SellPanel } from '../stock/SellPanel'

type Tab = 'sell' | 'sellers' | 'products' | 'invoices'
const TABS: { id: Tab; icon: typeof ShoppingCart }[] = [
  { id: 'sell', icon: ShoppingCart },
  { id: 'sellers', icon: Users },
  { id: 'products', icon: Package },
  { id: 'invoices', icon: FileText },
]

export function Stock() {
  const { t, language, role, agents, companyName, companyNameFr } = useAppStore()
  const [params, setParams] = useSearchParams()
  const tab = (TABS.some(x => x.id === params.get('tab')) ? params.get('tab') : 'sell') as Tab
  const [items, setItems] = useState<StockItem[]>([])
  const [invoices, setInvoices] = useState<SalesInvoice[]>([])
  const [sellers, setSellers] = useState<StockCustomer[]>([])
  const [loading, setLoading] = useState(true)

  const loadItems = useCallback(async () => setItems(await stockService.listItems()), [])
  const loadInvoices = useCallback(async () => setInvoices(await stockService.listInvoices()), [])
  const loadSellers = useCallback(async () => setSellers(await stockService.listCustomers()), [])
  const reloadAll = useCallback(async () => {
    await Promise.all([loadItems(), loadInvoices(), loadSellers()])
  }, [loadItems, loadInvoices, loadSellers])

  useEffect(() => {
    reloadAll()
      .catch(err => toast.error(err instanceof Error ? err.message : t('common.error')))
      .finally(() => setLoading(false))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reloadAll])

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
      owed: sellers.reduce((s, c) => s + Math.max(0, num(c.balance)), 0),
    }
  }, [items, invoices, sellers])

  const print = (inv: SalesInvoice) =>
    printInvoice(inv, {
      t,
      companyName: language === 'fr' ? companyNameFr || companyName : companyName,
      rtl: language === 'ar',
    })

  const setTab = (next: Tab, extra: Record<string, string> = {}) => {
    const p = new URLSearchParams(params)
    p.set('tab', next)
    p.delete('customer')
    for (const [k, v] of Object.entries(extra)) p.set(k, v)
    setParams(p, { replace: true })
  }

  const statCards = [
    { label: t('stock.stats.products'), value: String(stats.products), icon: Boxes, cls: 'text-blue-600' },
    { label: t('stock.stats.units'), value: stats.units.toLocaleString('fr-DZ'), icon: Package, cls: 'text-indigo-600' },
    { label: t('stock.stats.lowStock'), value: String(stats.low), icon: AlertTriangle, cls: stats.low ? 'text-amber-600' : 'text-gray-400' },
    { label: t('stock.stats.todaySales'), value: fmtMoney(stats.today, stats.currency), icon: TrendingUp, cls: 'text-green-600' },
    { label: t('stock.stats.owed'), value: fmtMoney(stats.owed, stats.currency), icon: HandCoins, cls: stats.owed ? 'text-red-600' : 'text-gray-400', tab: 'sellers' as Tab },
  ]

  return (
    <div className="space-y-5 p-4 lg:p-6">
      <div>
        <h1 className={PAGE_TITLE}>{t('stock.title')}</h1>
        <p className="text-sm text-gray-500 dark:text-gray-400">{t('stock.subtitle')}</p>
      </div>

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
        {statCards.map(({ label, value, icon: Icon, cls, ...rest }) => {
          const target = 'tab' in rest ? rest.tab : undefined
          const body = (
            <>
              <Icon className={cn('h-6 w-6 shrink-0', cls)} />
              <div className="min-w-0 text-start">
                <p className="text-base font-bold leading-tight text-gray-900 dark:text-white sm:text-lg">{value}</p>
                <p className="text-xs leading-tight text-gray-500">{label}</p>
              </div>
            </>
          )
          const box = 'flex items-center gap-3 rounded-2xl border border-gray-200 bg-white p-4 dark:border-gray-700 dark:bg-gray-800'
          return target ? (
            <button key={label} type="button" onClick={() => setTab(target)} className={cn(box, 'col-span-2 hover:border-blue-300 lg:col-span-1')}>{body}</button>
          ) : (
            <div key={label} className={box}>{body}</div>
          )
        })}
      </div>

      <div role="tablist" className="inline-flex w-full gap-1 rounded-xl bg-gray-100 p-1 dark:bg-gray-800 sm:w-auto">
        {TABS.map(({ id, icon: Icon }) => (
          <button key={id} role="tab" aria-selected={tab === id} type="button" onClick={() => setTab(id)}
            className={cn('inline-flex min-h-12 min-w-0 flex-1 flex-col items-center justify-center gap-0.5 rounded-lg px-1 py-1 text-xs font-medium transition-colors sm:min-h-11 sm:flex-none sm:flex-row sm:gap-2 sm:px-4 sm:py-0 sm:text-sm',
              tab === id ? 'bg-white text-blue-700 shadow dark:bg-gray-700 dark:text-white' : 'text-gray-600 hover:text-gray-900 dark:text-gray-400')}>
            <Icon className="h-4 w-4 shrink-0" /> <span className="truncate">{t(`stock.tabs.${id}`)}</span>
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
          sellers={sellers}
          onCreated={inv => {
            print(inv)
            void reloadAll()
          }}
        />
      ) : tab === 'sellers' ? (
        <SellersPanel
          sellers={sellers}
          canWrite={canWriteDomain(role)}
          initialStatementId={params.get('customer')}
          onDeepLinkUsed={() => {
            const p = new URLSearchParams(params)
            p.delete('customer')
            setParams(p, { replace: true })
          }}
          onChanged={loadSellers}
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
          onOpenSeller={id => setTab('sellers', { customer: id })}
          onChanged={reloadAll}
        />
      )}
    </div>
  )
}
