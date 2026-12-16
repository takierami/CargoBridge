import { api } from '../lib/apiClient'
import type {
  CustomerPayment,
  CustomerStatement,
  PaymentMethod,
  SalesInvoice,
  SalesInvoiceInput,
  StockAdjustMode,
  StockCustomer,
  StockCustomerInput,
  StockItem,
  StockItemInput,
  StockMovement,
} from '../types/stock'

interface Page<T> {
  results?: T[]
  next?: string | null
}

/** Follow DRF page-number pagination so large catalogues load completely. */
async function getAllPages<T>(path: string): Promise<T[]> {
  const sep = path.includes('?') ? '&' : '?'
  const all: T[] = []
  for (let page = 1; page <= 50; page++) {
    const data = await api.get<Page<T> | T[]>(`${path}${sep}page=${page}`)
    if (Array.isArray(data)) return data
    all.push(...(data.results ?? []))
    if (!data.next) break
  }
  return all
}

export const stockService = {
  listItems(): Promise<StockItem[]> {
    return getAllPages<StockItem>('/stock-items/')
  },

  findByCode(code: string): Promise<StockItem> {
    return api.get<StockItem>(`/stock-items/by-code/?code=${encodeURIComponent(code)}`)
  },

  createItem(data: StockItemInput): Promise<StockItem> {
    return api.post<StockItem>('/stock-items/', data)
  },

  updateItem(id: string, data: Partial<StockItemInput>): Promise<StockItem> {
    const { initialQuantity: _ignored, ...rest } = data
    return api.patch<StockItem>(`/stock-items/${id}/`, rest)
  },

  deleteItem(id: string): Promise<void> {
    return api.delete(`/stock-items/${id}/`)
  },

  adjust(id: string, mode: StockAdjustMode, quantity: number, note = '') {
    return api.post<{ item: StockItem; movement: StockMovement }>(
      `/stock-items/${id}/adjust/`,
      { mode, quantity, note },
    )
  },

  movements(id: string): Promise<StockMovement[]> {
    return api.get<StockMovement[]>(`/stock-items/${id}/movements/`)
  },

  listInvoices(): Promise<SalesInvoice[]> {
    return getAllPages<SalesInvoice>('/sales-invoices/')
  },

  createInvoice(data: SalesInvoiceInput): Promise<SalesInvoice> {
    return api.post<SalesInvoice>('/sales-invoices/', data)
  },

  updateInvoice(
    id: string,
    data: Partial<Pick<SalesInvoice, 'customerName' | 'customerPhone' | 'agentId' | 'notes' | 'amountPaid'>>,
  ): Promise<SalesInvoice> {
    return api.patch<SalesInvoice>(`/sales-invoices/${id}/`, data)
  },

  cancelInvoice(id: string, reason = ''): Promise<SalesInvoice> {
    return api.post<SalesInvoice>(`/sales-invoices/${id}/cancel/`, { reason })
  },

  listCustomers(): Promise<StockCustomer[]> {
    return getAllPages<StockCustomer>('/stock-customers/')
  },

  createCustomer(data: StockCustomerInput): Promise<StockCustomer> {
    return api.post<StockCustomer>('/stock-customers/', data)
  },

  updateCustomer(id: string, data: Partial<StockCustomerInput>): Promise<StockCustomer> {
    return api.patch<StockCustomer>(`/stock-customers/${id}/`, data)
  },

  deleteCustomer(id: string): Promise<void> {
    return api.delete(`/stock-customers/${id}/`)
  },

  statement(id: string, from?: string, to?: string): Promise<CustomerStatement> {
    const q = new URLSearchParams()
    if (from) q.set('from', from)
    if (to) q.set('to', to)
    const qs = q.toString()
    return api.get<CustomerStatement>(`/stock-customers/${id}/statement/${qs ? `?${qs}` : ''}`)
  },

  recordPayment(data: {
    customer: string
    amount: number
    paymentDate: string
    method: PaymentMethod
    note?: string
  }): Promise<CustomerPayment> {
    return api.post<CustomerPayment>('/customer-payments/', data)
  },

  voidPayment(id: string, reason = ''): Promise<CustomerPayment> {
    return api.post<CustomerPayment>(`/customer-payments/${id}/void/`, { reason })
  },
}
