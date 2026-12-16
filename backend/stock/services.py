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
from django.utils import timezone

from api import services as api_services

from .models import SalesInvoice, SalesInvoiceItem, StockItem, StockMovement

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

        customer_name = (data.get('customer_name') or '').strip()
        if not customer_name:
            raise StockError('Seller / customer name is required.')

        invoice = SalesInvoice.objects.create(
            organization=organization,
            invoice_number=api_services.next_sequence(organization, 'sales_invoice', 'FAC'),
            customer_name=customer_name[:255],
            customer_phone=(data.get('customer_phone') or '').strip()[:64],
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
