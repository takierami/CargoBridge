// Stock & sales (factures). Decimal money fields arrive from DRF as strings.

export type StockUnit = 'piece' | 'pair' | 'box' | 'carton' | 'kg' | 'meter'
export type StockMovementType = 'in' | 'out' | 'adjust' | 'sale' | 'return'
export type StockAdjustMode = 'in' | 'out' | 'set'
export type SalesInvoiceStatus = 'issued' | 'cancelled'

export interface StockItem {
  id: string
  code: string
  name: string
  category: string
  unit: StockUnit
  quantity: number
  minQuantity: number
  costPrice: string
  salePrice: string
  currency: string
  location: string
  notes: string
  isLowStock: boolean
  createdAt: string
  updatedAt: string
}

export interface StockItemInput {
  code: string
  name: string
  category?: string
  unit?: StockUnit
  minQuantity?: number
  costPrice?: string | number
  salePrice?: string | number
  currency?: string
  location?: string
  notes?: string
  /** Only honoured on create. */
  initialQuantity?: number
}

export interface StockMovement {
  id: string
  item: string
  itemCode: string
  itemName: string
  movementType: StockMovementType
  quantity: number
  balanceAfter: number
  invoice: string | null
  invoiceNumber: string
  note: string
  userName: string
  createdAt: string
}

export interface SalesInvoiceLine {
  id: string
  item: string
  code: string
  name: string
  quantity: number
  unitPrice: string
  lineTotal: string
}

export interface SalesInvoice {
  id: string
  invoiceNumber: string
  customerName: string
  customerPhone: string
  /** Seller account id (FK `customer`); null for walk-in buyers. */
  customer: string | null
  customerCode: string
  agentId: string | null
  agentName: string
  invoiceDate: string
  currency: string
  subtotal: string
  discount: string
  total: string
  amountPaid: string
  balanceDue: string
  status: SalesInvoiceStatus
  notes: string
  items: SalesInvoiceLine[]
  createdAt: string
}

export interface SalesInvoiceInput {
  customerName?: string
  customerPhone?: string
  /** Existing seller account id. */
  customer?: string | null
  /** Create a seller account from customerName/customerPhone in the same transaction. */
  saveCustomer?: boolean
  agentId?: string | null
  invoiceDate?: string
  currency?: string
  discount?: number
  amountPaid?: number
  notes?: string
  lines: { itemId: string; quantity: number; unitPrice?: number }[]
}

export type PaymentMethod = 'cash' | 'transfer' | 'cheque' | 'other'

/** A seller (reseller) account. Money fields are decimal strings; balance > 0 = owes us. */
export interface StockCustomer {
  id: string
  code: string
  name: string
  phone: string
  city: string
  address: string
  notes: string
  openingBalance: string
  currency: string
  balance: string | null
  invoicedTotal: string | null
  paidTotal: string | null
  lastInvoiceDate: string | null
  createdAt: string
}

export interface StockCustomerInput {
  name: string
  phone?: string
  city?: string
  address?: string
  notes?: string
  openingBalance?: string | number
}

export interface CustomerPayment {
  id: string
  paymentNumber: string
  customer: string
  customerName: string
  amount: string
  paymentDate: string
  method: PaymentMethod
  note: string
  isVoid: boolean
  voidReason: string
  createdAt: string
}

export type StatementRowType = 'invoice' | 'paid_at_sale' | 'payment'

export interface StatementRow {
  date: string
  type: StatementRowType
  reference: string
  id: string
  /** Payment note (payments only). */
  description: string
  /** Payment method code (payments only, '' otherwise). */
  method: PaymentMethod | ''
  /** Units sold (invoice rows only). */
  units: number
  debit: string
  credit: string
  balance: string
}

export interface CustomerStatement {
  customer: StockCustomer
  dateFrom: string | null
  dateTo: string | null
  openingBalance: string
  totalDebit: string
  totalCredit: string
  closingBalance: string
  rows: StatementRow[]
}
