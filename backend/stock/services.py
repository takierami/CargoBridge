"""
Stock business logic. Every quantity change goes through apply_movement so that
StockItem.quantity always equals the sum of its StockMovement rows.

Concurrency: callers lock StockItem rows with select_for_update (ordered by id to
avoid deadlocks when two invoices touch the same products) before changing them.
"""

from __future__ import annotations

from collections import OrderedDict
from decimal import ROUND_HALF_UP, Decimal

from django.db import transaction
from django.db.models import F
from django.utils import timezone

from api import services as api_services

from .models import (
    CustomerPayment,
    SalesInvoice,
    SalesInvoiceItem,
    StockCustomer,
    StockItem,
    StockMovement,
)

CENT = Decimal('0.01')


class StockError(ValueError):
    """Business-rule violation; views turn it into HTTP 400."""


def money(value) -> Decimal:
    try:
        return Decimal(str(value if value not in (None, '') else 0)).quantize(CENT, ROUND_HALF_UP)
    except Exception as exc:  # decimal.InvalidOperation and friends
        raise StockError(f'Invalid amount: {value!r}') from exc


def apply_movement(
    item: StockItem,
    *,
    movement_type: str,
    delta: int,
    user=None,
    note: str = '',
    invoice: SalesInvoice | None = None,
) -> StockMovement:
    """Change a LOCKED item's quantity by delta and write the ledger row."""
    if delta == 0:
        raise StockError('Quantity change cannot be zero.')
    new_balance = item.quantity + delta
    if new_balance < 0:
        raise StockError(
            f'Not enough stock for {item.code}: available {item.quantity}, requested {-delta}.'
        )
    item.quantity = new_balance
    item.save(update_fields=['quantity', 'updated_at'])
    return StockMovement.objects.create(
        organization=item.organization,
        item=item,
        movement_type=movement_type,
        quantity=delta,
        balance_after=new_balance,
        invoice=invoice,
        note=(note or '')[:255],
        user=user if getattr(user, 'is_authenticated', False) else None,
    )


def adjust_stock(item_id, *, organization, mode: str, quantity, user=None, note: str = '') -> StockMovement:
    """
    mode='in'     add `quantity` (new delivery)
    mode='out'    remove `quantity` (damaged, gift, manual sale)
    mode='set'    physical count: the shelf really holds `quantity`
    """
    try:
        quantity = int(quantity)
    except (TypeError, ValueError) as exc:
        raise StockError('Quantity must be a whole number.') from exc

    with transaction.atomic():
        item = StockItem.objects.select_for_update().get(
            pk=item_id, organization=organization, is_deleted=False,
        )
        if mode == 'in':
            if quantity <= 0:
                raise StockError('Quantity must be greater than zero.')
            return apply_movement(item, movement_type='in', delta=quantity, user=user, note=note)
        if mode == 'out':
            if quantity <= 0:
                raise StockError('Quantity must be greater than zero.')
            return apply_movement(item, movement_type='out', delta=-quantity, user=user, note=note)
        if mode == 'set':
            if quantity < 0:
                raise StockError('Counted quantity cannot be negative.')
            delta = quantity - item.quantity
            if delta == 0:
                raise StockError('Counted quantity equals current stock; nothing to adjust.')
            return apply_movement(item, movement_type='adjust', delta=delta, user=user, note=note)
    raise StockError("mode must be one of 'in', 'out', 'set'.")


def issue_invoice(*, organization, user, data: dict) -> SalesInvoice:
    """
    Create a facture and deduct stock in one transaction.
    data: customer_name, customer_phone?, agent (Agent|None), invoice_date?, currency?,
          discount?, amount_paid?, notes?, lines=[{item_id, quantity, unit_price?}]
    """
    lines = data.get('lines') or []
    if not lines:
        raise StockError('An invoice needs at least one product line.')

    parsed = []
    for idx, line in enumerate(lines, start=1):
        try:
            qty = int(line.get('quantity'))
        except (TypeError, ValueError) as exc:
            raise StockError(f'Line {idx}: quantity must be a whole number.') from exc
        if qty <= 0:
            raise StockError(f'Line {idx}: quantity must be greater than zero.')
        item_id = line.get('item_id') or line.get('item')
        if not item_id:
            raise StockError(f'Line {idx}: product is required.')
        unit_price = line.get('unit_price')
        parsed.append({
            'item_id': str(item_id),
            'quantity': qty,
            'unit_price': None if unit_price in (None, '') else money(unit_price),
        })

    demand: OrderedDict[str, int] = OrderedDict()
    for p in parsed:
        demand[p['item_id']] = demand.get(p['item_id'], 0) + p['quantity']

    with transaction.atomic():
        locked = {
            str(i.pk): i
            for i in StockItem.objects.select_for_update()
            .filter(organization=organization, is_deleted=False, pk__in=list(demand))
            .order_by('pk')
        }
        missing = [i for i in demand if i not in locked]
        if missing:
            raise StockError('One or more products were not found (deleted or wrong organization).')

        shortages = [
            f'{locked[i].code} (available {locked[i].quantity}, requested {q})'
            for i, q in demand.items()
            if q > locked[i].quantity
        ]
        if shortages:
            raise StockError('Not enough stock: ' + '; '.join(shortages))

        subtotal = Decimal('0.00')
        for p in parsed:
            item = locked[p['item_id']]
            price = p['unit_price'] if p['unit_price'] is not None else money(item.sale_price)
            if price < 0:
                raise StockError(f'{item.code}: price cannot be negative.')
            p['unit_price'] = price
            p['line_total'] = (price * p['quantity']).quantize(CENT, ROUND_HALF_UP)
            subtotal += p['line_total']

        discount = money(data.get('discount'))
        if discount < 0 or discount > subtotal:
            raise StockError('Discount must be between 0 and the subtotal.')
        total = subtotal - discount
        amount_paid = money(data.get('amount_paid'))
        if amount_paid < 0 or amount_paid > total:
            raise StockError('Amount paid must be between 0 and the invoice total.')

        customer = data.get('customer')
        customer_name = (data.get('customer_name') or '').strip()
        customer_phone = (data.get('customer_phone') or '').strip()
        if customer is not None:
            # Snapshot the account's details unless the cashier typed something specific.
            customer_name = customer_name or customer.name
            customer_phone = customer_phone or customer.phone
        elif data.get('save_customer') and customer_name:
            customer = create_customer(
                organization=organization,
                data={'name': customer_name, 'phone': customer_phone},
            )
        if not customer_name:
            raise StockError('Seller / customer name is required.')

        invoice = SalesInvoice.objects.create(
            organization=organization,
            invoice_number=api_services.next_sequence(organization, 'sales_invoice', 'FAC'),
            customer_name=customer_name[:255],
            customer_phone=customer_phone[:64],
            customer=customer,
            agent=data.get('agent'),
            invoice_date=data.get('invoice_date') or timezone.localdate(),
            currency=(data.get('currency') or 'DZD')[:8],
            subtotal=subtotal,
            discount=discount,
            total=total,
            amount_paid=amount_paid,
            notes=data.get('notes') or '',
            created_by=user if getattr(user, 'is_authenticated', False) else None,
        )
        for p in parsed:
            item = locked[p['item_id']]
            SalesInvoiceItem.objects.create(
                organization=organization,
                invoice=invoice,
                item=item,
                code=item.code,
                name=item.name,
                quantity=p['quantity'],
                unit_price=p['unit_price'],
                line_total=p['line_total'],
            )
            apply_movement(
                item, movement_type='sale', delta=-p['quantity'], user=user,
                note=invoice.invoice_number, invoice=invoice,
            )
        return invoice


def cancel_invoice(invoice_id, *, organization, user, reason: str = '') -> SalesInvoice:
    """Cancel a facture and put every sold unit back in stock."""
    with transaction.atomic():
        invoice = SalesInvoice.objects.select_for_update().get(pk=invoice_id, organization=organization)
        if invoice.status == 'cancelled':
            raise StockError('This invoice is already cancelled.')
        lines = list(invoice.items.all())
        items = {
            i.pk: i
            for i in StockItem.objects.select_for_update()
            .filter(pk__in=[ln.item_id for ln in lines])
            .order_by('pk')
        }
        for ln in lines:
            apply_movement(
                items[ln.item_id], movement_type='return', delta=ln.quantity, user=user,
                note=f'{invoice.invoice_number} cancelled' + (f': {reason}' if reason else ''),
                invoice=invoice,
            )
        invoice.status = 'cancelled'
        invoice.cancelled_by = user if getattr(user, 'is_authenticated', False) else None
        invoice.cancelled_at = timezone.now()
        if reason:
            invoice.notes = (invoice.notes + '\n' if invoice.notes else '') + f'[Cancelled] {reason}'
        invoice.save(update_fields=['status', 'cancelled_by', 'cancelled_at', 'notes', 'updated_at'])
        return invoice


# ---------------------------------------------------------------------------
# Sellers (customer accounts)
#
#   balance = opening_balance
#           + Σ total        of ISSUED invoices          (what they bought)
#           − Σ amount_paid  of ISSUED invoices          (paid at the counter)
#           − Σ amount       of non-void payments        (paid later, on account)
#
# Positive = the seller owes us. Cancelled invoices and voided payments never count.
# ---------------------------------------------------------------------------


def create_customer(*, organization, data: dict) -> StockCustomer:
    name = (data.get('name') or '').strip()
    if not name:
        raise StockError('Seller name is required.')
    return StockCustomer.objects.create(
        organization=organization,
        code=api_services.next_sequence(organization, 'stock_customer', 'CLT'),
        name=name[:255],
        phone=(data.get('phone') or '').strip()[:64],
        city=(data.get('city') or '').strip()[:128],
        address=data.get('address') or '',
        notes=data.get('notes') or '',
        opening_balance=money(data.get('opening_balance')),
        currency=(data.get('currency') or 'DZD')[:8],
    )


def with_balances(qs):
    """Annotate a StockCustomer queryset with invoiced/paid/balance in ONE query."""
    from django.db.models import DecimalField, OuterRef, Subquery, Sum, Value
    from django.db.models.functions import Coalesce

    dec = DecimalField(max_digits=16, decimal_places=2)
    zero = Value(Decimal('0.00'), output_field=dec)

    def summed(model_qs, field):
        sub = (
            model_qs.filter(customer=OuterRef('pk'))
            .order_by()
            .values('customer')
            .annotate(s=Sum(field))
            .values('s')
        )
        return Coalesce(Subquery(sub, output_field=dec), zero)

    issued = SalesInvoice.objects.filter(status='issued')
    return qs.annotate(
        invoiced_total=summed(issued, 'total'),
        paid_at_sale=summed(issued, 'amount_paid'),
        payments_total=summed(CustomerPayment.objects.filter(is_void=False), 'amount'),
    ).annotate(
        balance=F('opening_balance') + F('invoiced_total') - F('paid_at_sale') - F('payments_total'),
    )


def customer_balance(customer: StockCustomer) -> Decimal:
    return with_balances(StockCustomer.objects.filter(pk=customer.pk)).get().balance


def record_payment(*, organization, customer: StockCustomer, user, data: dict) -> CustomerPayment:
    amount = money(data.get('amount'))
    if amount <= 0:
        raise StockError('Payment amount must be greater than zero.')
    if customer.is_deleted or customer.organization_id != organization.pk:
        raise StockError('Seller not found.')
    with transaction.atomic():
        return CustomerPayment.objects.create(
            organization=organization,
            payment_number=api_services.next_sequence(organization, 'customer_payment', 'RCP'),
            customer=customer,
            amount=amount,
            payment_date=data.get('payment_date') or timezone.localdate(),
            method=data.get('method') or 'cash',
            note=(data.get('note') or '')[:255],
            created_by=user if getattr(user, 'is_authenticated', False) else None,
        )


def void_payment(payment_id, *, organization, user, reason: str = '') -> CustomerPayment:
    with transaction.atomic():
        payment = CustomerPayment.objects.select_for_update().get(pk=payment_id, organization=organization)
        if payment.is_void:
            raise StockError('This payment is already voided.')
        payment.is_void = True
        payment.voided_by = user if getattr(user, 'is_authenticated', False) else None
        payment.voided_at = timezone.now()
        payment.void_reason = (reason or '')[:255]
        payment.save(update_fields=['is_void', 'voided_by', 'voided_at', 'void_reason', 'updated_at'])
        return payment


def soft_delete_customer(customer: StockCustomer, *, user) -> None:
    if customer_balance(customer) != 0:
        raise StockError('This seller still has a non-zero balance. Settle it before deleting.')
    customer.is_deleted = True
    customer.deleted_by = user if getattr(user, 'is_authenticated', False) else None
    customer.deleted_at = timezone.now()
    customer.save(update_fields=['is_deleted', 'deleted_by', 'deleted_at', 'updated_at'])


def build_customer_statement(customer: StockCustomer, *, date_from=None, date_to=None) -> dict:
    """
    Chronological account statement (كشف حساب) with a running balance.
    Each issued invoice gives a debit row; cash taken at the counter gives a credit row
    on the same date; each non-void payment gives a credit row. With date_from, earlier
    rows are folded into "balance brought forward".
    """
    entries = []
    for inv in customer.invoices.filter(status='issued').prefetch_related('items').order_by('invoice_date', 'created_at'):
        entries.append({
            'date': inv.invoice_date, 'sort': inv.created_at, 'type': 'invoice',
            'reference': inv.invoice_number, 'id': str(inv.pk),
            'description': '', 'method': '', 'units': sum(i.quantity for i in inv.items.all()),
            'debit': inv.total, 'credit': Decimal('0.00'),
        })
        if inv.amount_paid > 0:
            entries.append({
                'date': inv.invoice_date, 'sort': inv.created_at, 'type': 'paid_at_sale',
                'reference': inv.invoice_number, 'id': str(inv.pk), 'description': '', 'method': '', 'units': 0,
                'debit': Decimal('0.00'), 'credit': inv.amount_paid,
            })
    for pay in customer.payments.filter(is_void=False):
        entries.append({
            'date': pay.payment_date, 'sort': pay.created_at, 'type': 'payment',
            'reference': pay.payment_number, 'id': str(pay.pk),
            # Method is sent as a code so the client can show it in the user's language.
            'description': pay.note, 'method': pay.method, 'units': 0,
            'debit': Decimal('0.00'), 'credit': pay.amount,
        })
    entries.sort(key=lambda e: (e['date'], e['sort'], e['type'] != 'invoice'))

    brought_forward = customer.opening_balance
    rows = []
    running = customer.opening_balance
    total_debit = total_credit = Decimal('0.00')
    for e in entries:
        if date_to and e['date'] > date_to:
            continue
        running += e['debit'] - e['credit']
        if date_from and e['date'] < date_from:
            brought_forward = running
            continue
        total_debit += e['debit']
        total_credit += e['credit']
        rows.append({
            'date': e['date'].isoformat(), 'type': e['type'], 'reference': e['reference'],
            'id': e['id'], 'description': e['description'], 'method': e['method'], 'units': e['units'],
            'debit': str(e['debit']), 'credit': str(e['credit']), 'balance': str(running),
        })
    return {
        'date_from': date_from.isoformat() if date_from else None,
        'date_to': date_to.isoformat() if date_to else None,
        'opening_balance': str(brought_forward),
        'total_debit': str(total_debit),
        'total_credit': str(total_credit),
        'closing_balance': str(brought_forward + total_debit - total_credit),
        'rows': rows,
    }
