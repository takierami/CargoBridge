"""
Stock & sales domain.

Design rules (see PROJECT_CONTEXT.md §Stock):
- StockItem.quantity is a cached balance. It is ONLY changed by services.apply_movement,
  which writes an append-only StockMovement row under a row lock.
- A SalesInvoice ("facture") is immutable once issued: its lines and totals never change.
  To correct one, cancel it (stock is returned) and issue a new one.
"""

from django.conf import settings
from django.db import models

from api.models import OrgModel


class StockItem(OrgModel):
    UNIT_CHOICES = [
        ('piece', 'Piece'),
        ('pair', 'Pair'),
        ('box', 'Box'),
        ('carton', 'Carton'),
        ('kg', 'Kilogram'),
        ('meter', 'Meter'),
    ]

    code = models.CharField(max_length=64)
    name = models.CharField(max_length=255)
    category = models.CharField(max_length=128, blank=True, default='')
    unit = models.CharField(max_length=16, choices=UNIT_CHOICES, default='piece')
    quantity = models.IntegerField(default=0)
    min_quantity = models.IntegerField(default=0)
    cost_price = models.DecimalField(max_digits=14, decimal_places=2, default=0)
    sale_price = models.DecimalField(max_digits=14, decimal_places=2, default=0)
    currency = models.CharField(max_length=8, default='DZD')
    location = models.CharField(max_length=128, blank=True, default='')
    notes = models.TextField(blank=True, default='')
    is_deleted = models.BooleanField(default=False)
    deleted_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        null=True,
        blank=True,
        on_delete=models.SET_NULL,
        related_name='deleted_stock_items',
    )
    deleted_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        ordering = ['code']
        constraints = [
            models.UniqueConstraint(
                fields=['organization', 'code'],
                condition=models.Q(is_deleted=False),
                name='uniq_stock_item_org_code_active',
            ),
            models.CheckConstraint(
                check=models.Q(quantity__gte=0),
                name='stock_item_quantity_non_negative',
            ),
        ]
        indexes = [
            models.Index(fields=['organization', 'code']),
        ]

    def __str__(self):
        return f'{self.code} — {self.name}'


class StockMovement(OrgModel):
    """Append-only stock ledger. quantity is signed: + adds stock, − removes it."""

    TYPE_CHOICES = [
        ('in', 'Stock in'),
        ('out', 'Stock out'),
        ('adjust', 'Count adjustment'),
        ('sale', 'Sale'),
        ('return', 'Return / invoice cancelled'),
    ]

    item = models.ForeignKey(StockItem, on_delete=models.RESTRICT, related_name='movements')
    movement_type = models.CharField(max_length=16, choices=TYPE_CHOICES)
    quantity = models.IntegerField()
    balance_after = models.IntegerField()
    invoice = models.ForeignKey(
        'SalesInvoice', null=True, blank=True, on_delete=models.RESTRICT, related_name='movements',
    )
    note = models.CharField(max_length=255, blank=True, default='')
    user = models.ForeignKey(
        settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.SET_NULL,
        related_name='stock_movements',
    )

    class Meta:
        ordering = ['-created_at']
        indexes = [models.Index(fields=['organization', 'item', '-created_at'])]


class StockCustomer(OrgModel):
    """A seller / reseller who buys from us on account. Balance is derived, never stored."""

    code = models.CharField(max_length=32)
    name = models.CharField(max_length=255)
    phone = models.CharField(max_length=64, blank=True, default='')
    city = models.CharField(max_length=128, blank=True, default='')
    address = models.TextField(blank=True, default='')
    notes = models.TextField(blank=True, default='')
    # Debt that existed before the seller was entered in the system (+ owes us, - we owe them).
    opening_balance = models.DecimalField(max_digits=14, decimal_places=2, default=0)
    currency = models.CharField(max_length=8, default='DZD')
    is_deleted = models.BooleanField(default=False)
    deleted_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.SET_NULL,
        related_name='deleted_stock_customers',
    )
    deleted_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        ordering = ['name']
        constraints = [
            models.UniqueConstraint(
                fields=['organization', 'code'], name='uniq_stock_customer_org_code',
            ),
        ]

    def __str__(self):
        return f'{self.code} — {self.name}'


class CustomerPayment(OrgModel):
    """Money received on a seller's account (not tied to one invoice). Voided, never deleted."""

    METHOD_CHOICES = [
        ('cash', 'Cash'),
        ('transfer', 'Bank transfer'),
        ('cheque', 'Cheque'),
        ('other', 'Other'),
    ]

    payment_number = models.CharField(max_length=32)
    customer = models.ForeignKey(StockCustomer, on_delete=models.RESTRICT, related_name='payments')
    amount = models.DecimalField(max_digits=14, decimal_places=2)
    payment_date = models.DateField()
    method = models.CharField(max_length=16, choices=METHOD_CHOICES, default='cash')
    note = models.CharField(max_length=255, blank=True, default='')
    created_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.SET_NULL,
        related_name='customer_payments_created',
    )
    is_void = models.BooleanField(default=False)
    voided_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.SET_NULL,
        related_name='customer_payments_voided',
    )
    voided_at = models.DateTimeField(null=True, blank=True)
    void_reason = models.CharField(max_length=255, blank=True, default='')

    class Meta:
        ordering = ['-payment_date', '-created_at']
        constraints = [
            models.UniqueConstraint(
                fields=['organization', 'payment_number'], name='uniq_customer_payment_org_number',
            ),
            models.CheckConstraint(check=models.Q(amount__gt=0), name='customer_payment_amount_positive'),
        ]


class SalesInvoice(OrgModel):
    STATUS_CHOICES = [
        ('issued', 'Issued'),
        ('cancelled', 'Cancelled'),
    ]

    invoice_number = models.CharField(max_length=32)
    customer_name = models.CharField(max_length=255)
    customer_phone = models.CharField(max_length=64, blank=True, default='')
    # Optional: invoices for walk-in buyers have no customer account.
    customer = models.ForeignKey(
        StockCustomer, null=True, blank=True, on_delete=models.RESTRICT, related_name='invoices',
    )
    agent = models.ForeignKey(
        'api.Agent', null=True, blank=True, on_delete=models.SET_NULL, related_name='sales_invoices',
    )
    invoice_date = models.DateField()
    currency = models.CharField(max_length=8, default='DZD')
    subtotal = models.DecimalField(max_digits=14, decimal_places=2, default=0)
    discount = models.DecimalField(max_digits=14, decimal_places=2, default=0)
    total = models.DecimalField(max_digits=14, decimal_places=2, default=0)
    amount_paid = models.DecimalField(max_digits=14, decimal_places=2, default=0)
    status = models.CharField(max_length=16, choices=STATUS_CHOICES, default='issued')
    notes = models.TextField(blank=True, default='')
    created_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.SET_NULL,
        related_name='sales_invoices_created',
    )
    cancelled_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.SET_NULL,
        related_name='sales_invoices_cancelled',
    )
    cancelled_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        ordering = ['-created_at']
        constraints = [
            models.UniqueConstraint(
                fields=['organization', 'invoice_number'],
                name='uniq_sales_invoice_org_number',
            ),
            models.CheckConstraint(
                check=models.Q(discount__gte=0) & models.Q(amount_paid__gte=0),
                name='sales_invoice_money_non_negative',
            ),
        ]

    def __str__(self):
        return self.invoice_number


class SalesInvoiceItem(OrgModel):
    """Line item. code/name are snapshots so the facture prints the same forever."""

    invoice = models.ForeignKey(SalesInvoice, on_delete=models.CASCADE, related_name='items')
    item = models.ForeignKey(StockItem, on_delete=models.RESTRICT, related_name='invoice_lines')
    code = models.CharField(max_length=64)
    name = models.CharField(max_length=255)
    quantity = models.PositiveIntegerField()
    unit_price = models.DecimalField(max_digits=14, decimal_places=2)
    line_total = models.DecimalField(max_digits=14, decimal_places=2)

    class Meta:
        ordering = ['created_at']
