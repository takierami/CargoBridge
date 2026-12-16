"""
Create a ready-to-try account for a shop owner: a new organization, an owner login and
(by default) realistic shoe-shop demo data for the Stock & Factures module.

    python manage.py create_trial_account --username shop_karim --company "Chaussures Karim"
    python manage.py create_trial_account --username shop_karim --email karim@mail.com --password 'Secret-2026!'
    python manage.py create_trial_account --username shop_karim --empty      # no demo data

Everything is written through stock.services, so the demo follows exactly the same rules as
real use (stock ledger, server-computed totals, seller balances). It runs in one transaction:
if anything fails, nothing is created. Prints the login details at the end.
"""
import secrets
from datetime import timedelta
from decimal import Decimal

from django.core.management.base import BaseCommand, CommandError
from django.db import transaction
from django.utils import timezone

from accounts.models import UserProfile
from accounts.serializers import RegisterSerializer
from stock import services
from stock.models import CustomerPayment, SalesInvoice, StockCustomer, StockItem

# (code prefix, name, category, cost, sale price, sizes)
MODELS = [
    ('AF1', 'Nike Air Force 1', 'رياضي', '5200', '6900', (40, 41, 42, 43, 44)),
    ('SMB', 'Adidas Samba', 'رياضي', '4800', '6400', (40, 41, 42, 43, 44)),
    ('NB574', 'New Balance 574', 'رياضي', '4500', '5900', (40, 41, 42, 43, 44)),
    ('MOC', 'Mocassin cuir', 'كلاسيكي', '3100', '4500', (40, 41, 42, 43, 44)),
    ('DRB', 'Derby cuir noir', 'كلاسيكي', '3600', '5200', (40, 41, 42, 43, 44)),
    ('BOT', 'Bottine femme', 'نسائي', '3900', '5600', (36, 37, 38, 39, 40)),
    ('BAL', 'Ballerine', 'نسائي', '1800', '2800', (36, 37, 38, 39, 40)),
    ('KID', 'Basket enfant', 'أطفال', '1500', '2400', (28, 30, 32, 34, 36)),
]

# name, city, phone, opening balance (debt from before the app)
SELLERS = [
    ('محل الأمل للأحذية', 'وهران', '0555 00 00 01', '45000'),
    ('بوتيك ياسين', 'الجزائر', '0555 00 00 02', '0'),
    ('أحذية النور', 'سطيف', '0555 00 00 03', '12000'),
    ('محل الفرسان', 'قسنطينة', '0555 00 00 04', '0'),
    ('سارة للأحذية', 'البليدة', '0555 00 00 05', '0'),
]


def _password() -> str:
    # Readable but strong: e.g. "Essai-7K4M-9QX2" (no 0/O/1/I to avoid reading mistakes).
    alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'
    part = lambda: ''.join(secrets.choice(alphabet) for _ in range(4))  # noqa: E731
    return f'Essai-{part()}-{part()}'


class Command(BaseCommand):
    help = 'Create a trial organization + owner login, with shoe-shop demo data for Stock & Factures.'

    def add_arguments(self, parser):
        parser.add_argument('--username', required=True)
        parser.add_argument('--company', default='Boutique Chaussures (essai)', help='Organization name')
        parser.add_argument('--email', default='', help='Defaults to <username>@trial.invalid (no mail is sent)')
        parser.add_argument('--password', default='', help='Generated when omitted')
        parser.add_argument('--empty', action='store_true', help='Create the login only, no demo data')

    def handle(self, *args, **opts):
        password = opts['password'] or _password()
        data = {
            'username': opts['username'].strip(),
            'email': opts['email'] or f"{opts['username'].strip()}@trial.invalid",
            'password': password,
            'role': UserProfile.ROLE_OWNER,
            'office': UserProfile.OFFICE_ALGERIA,
            'company_name': opts['company'].strip(),
        }
        serializer = RegisterSerializer(data=data)
        if not serializer.is_valid():
            raise CommandError(str(serializer.errors))

        with transaction.atomic():
            user = serializer.save()
            org = user.profile.organization
            summary = '' if opts['empty'] else seed_shoe_shop(org, user)

        self.stdout.write(self.style.SUCCESS('Trial account created'))
        self.stdout.write(f'  Organization : {org.name} ({org.id})')
        self.stdout.write(f'  Username     : {user.username}')
        self.stdout.write(f'  Password     : {password}')
        self.stdout.write(f'  Role         : owner (Algeria office)')
        if summary:
            self.stdout.write(f'  Demo data    : {summary}')
        self.stdout.write('  Open /stock after logging in. Change the password from Settings after the trial.')


def seed_shoe_shop(org, user) -> str:
    """Products, sellers, invoices and payments that show every state of the module."""
    today = timezone.localdate()
    day = lambda n: today - timedelta(days=n)  # noqa: E731

    items = {}
    for m_i, (prefix, name, category, cost, price, sizes) in enumerate(MODELS):
        for s_i, size in enumerate(sizes):
            code = f'{prefix}-{size}'
            item = StockItem.objects.create(
                organization=org, code=code, name=f'{name} · {size}', category=category, unit='pair',
                cost_price=Decimal(cost), sale_price=Decimal(price), min_quantity=3,
            )
            # Varied stock; two sizes deliberately low so the "low stock" alert has something to show.
            qty = 2 if (m_i, s_i) in {(0, 4), (5, 0)} else 8 + ((m_i * 7 + s_i * 5) % 17)
            services.apply_movement(item, movement_type='in', delta=qty, user=user, note='Stock initial (démo)')
            items[code] = item

    sellers = [
        services.create_customer(organization=org, data={
            'name': n, 'city': c, 'phone': p, 'opening_balance': ob,
            'notes': 'دين سابق قبل استعمال التطبيق' if Decimal(ob) else '',
        })
        for n, c, p, ob in SELLERS
    ]
    amal, yacine, nour, fourssane, sara = sellers

    def sell(customer, when, lines, paid='0', name='', discount='0'):
        return services.issue_invoice(organization=org, user=user, data={
            'customer': customer, 'customer_name': name, 'invoice_date': when,
            'discount': discount, 'amount_paid': paid,
            'lines': [{'item_id': str(items[c].pk), 'quantity': q} for c, q in lines],
        })

    def pay(customer, when, amount, method='cash', note=''):
        services.record_payment(organization=org, customer=customer, user=user, data={
            'amount': amount, 'payment_date': when, 'method': method, 'note': note,
        })

    # Owes a lot: old debt + two invoices, one partial payment.
    sell(amal, day(20), [('AF1-42', 3), ('AF1-43', 2), ('SMB-41', 2)], paid='10000')
    sell(amal, day(6), [('MOC-42', 4), ('DRB-43', 2)], discount='1000')
    pay(amal, day(3), '20000', 'transfer', 'تحويل بريدي')
    # Settled: bought, then paid exactly the balance.
    inv = sell(yacine, day(15), [('NB574-41', 2), ('NB574-42', 2)], paid='5000')
    pay(yacine, day(9), str(inv.total - inv.amount_paid), 'cash')
    # Old debt only partly paid, one recent invoice.
    pay(nour, day(12), '7000', 'cheque', 'شيك رقم 0042')
    sell(nour, day(2), [('BOT-38', 3), ('BAL-37', 4)])
    # Paid ahead: credit balance.
    inv = sell(fourssane, day(10), [('KID-30', 3), ('KID-32', 3)], paid='6000')
    pay(fourssane, day(4), str(inv.total - inv.amount_paid + Decimal('3000')), 'cash', 'دفعة مسبقة')
    # Sold today, nothing paid yet.
    sell(sara, day(0), [('BAL-38', 2), ('BOT-39', 2)])
    # Walk-in buyers (no account), one of them cancelled to show the restock.
    sell(None, day(1), [('SMB-42', 1)], paid='6400', name='زبون عابر')
    walk = sell(None, day(0), [('AF1-41', 1)], paid='6900', name='زبون عابر')
    services.cancel_invoice(walk.pk, organization=org, user=user, reason='خطأ في المقاس (مثال)')

    owing = services.with_balances(StockCustomer.objects.filter(organization=org)).filter(balance__gt=0).count()
    invoices = SalesInvoice.objects.filter(organization=org)
    payments = CustomerPayment.objects.filter(organization=org).count()
    return (f'{len(items)} products, {len(sellers)} sellers ({owing} owing), '
            f'{invoices.count()} invoices ({invoices.filter(status="cancelled").count()} cancelled), {payments} payments')
