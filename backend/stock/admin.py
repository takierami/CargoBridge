from django.contrib import admin

from .models import CustomerPayment, SalesInvoice, SalesInvoiceItem, StockCustomer, StockItem, StockMovement


@admin.register(StockItem)
class StockItemAdmin(admin.ModelAdmin):
    list_display = ('code', 'name', 'quantity', 'min_quantity', 'sale_price', 'currency', 'organization', 'is_deleted')
    list_filter = ('organization', 'is_deleted', 'unit')
    search_fields = ('code', 'name', 'category')
    readonly_fields = ('quantity',)


@admin.register(StockMovement)
class StockMovementAdmin(admin.ModelAdmin):
    list_display = ('created_at', 'item', 'movement_type', 'quantity', 'balance_after', 'invoice', 'user')
    list_filter = ('organization', 'movement_type')
    search_fields = ('item__code', 'note')

    def has_change_permission(self, request, obj=None):
        return False  # append-only ledger

    def has_delete_permission(self, request, obj=None):
        return False


class SalesInvoiceItemInline(admin.TabularInline):
    model = SalesInvoiceItem
    extra = 0
    can_delete = False
    readonly_fields = ('item', 'code', 'name', 'quantity', 'unit_price', 'line_total')


@admin.register(SalesInvoice)
class SalesInvoiceAdmin(admin.ModelAdmin):
    list_display = ('invoice_number', 'invoice_date', 'customer_name', 'agent', 'total', 'amount_paid', 'status', 'organization')
    list_filter = ('organization', 'status')
    search_fields = ('invoice_number', 'customer_name', 'customer_phone')
    inlines = [SalesInvoiceItemInline]
    readonly_fields = ('subtotal', 'total', 'status', 'cancelled_by', 'cancelled_at')


@admin.register(StockCustomer)
class StockCustomerAdmin(admin.ModelAdmin):
    list_display = ('code', 'name', 'phone', 'city', 'opening_balance', 'organization', 'is_deleted')
    list_filter = ('organization', 'is_deleted')
    search_fields = ('code', 'name', 'phone')


@admin.register(CustomerPayment)
class CustomerPaymentAdmin(admin.ModelAdmin):
    list_display = ('payment_number', 'payment_date', 'customer', 'amount', 'method', 'is_void', 'organization')
    list_filter = ('organization', 'method', 'is_void')
    search_fields = ('payment_number', 'customer__name')
    readonly_fields = ('amount', 'customer', 'is_void', 'voided_by', 'voided_at')
