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
  customerName: string
  customerPhone?: string
  agentId?: string | null
  invoiceDate?: string
  currency?: string
  discount?: number
  amountPaid?: number
  notes?: string
  lines: { itemId: string; quantity: number; unitPrice?: number }[]
}
