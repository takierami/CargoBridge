import re
from decimal import Decimal
from io import StringIO
from unittest import mock

from django.contrib.auth import get_user_model
from django.core.management import CommandError, call_command
from django.db.models import Sum
from django.test import TestCase
from rest_framework.test import APIClient

from accounts.models import Organization
from stock import services
from stock.models import CustomerPayment, SalesInvoice, StockCustomer, StockItem, StockMovement

User = get_user_model()


def run(*args):
    out = StringIO()
    call_command('create_trial_account', *args, stdout=out)
    return out.getvalue()


class TrialAccountCommandTests(TestCase):
    def test_creates_owner_login_with_consistent_demo_data(self):
        out = run('--username', 'shop_trial', '--company', 'Chaussures Karim')
        password = re.search(r'Password\s+: (\S+)', out).group(1)
        self.assertRegex(password, r'^Essai-[A-Z2-9]{4}-[A-Z2-9]{4}$')

        user = User.objects.get(username='shop_trial')
        org = user.profile.organization
        self.assertEqual((user.profile.role, user.profile.office, org.name), ('owner', 'algeria', 'Chaussures Karim'))

        # The printed password works on the real login endpoint.
        res = APIClient().post('/api/auth/token/', {'username': 'shop_trial', 'password': password}, format='json')
        self.assertEqual(res.status_code, 200, res.data)

        # Stock ledger invariant holds for every demo product, and low stock is demonstrated.
        items = StockItem.objects.filter(organization=org)
        self.assertEqual(items.count(), 40)
        for item in items:
            ledger = StockMovement.objects.filter(item=item).aggregate(s=Sum('quantity'))['s'] or 0
            self.assertEqual(item.quantity, ledger, item.code)
            self.assertGreaterEqual(item.quantity, 0)
        self.assertTrue(any(i.quantity <= i.min_quantity for i in items))

        # Invoices, a cancelled one, walk-ins and payments exist.
        invoices = SalesInvoice.objects.filter(organization=org)
        self.assertEqual(invoices.count(), 8)
        self.assertEqual(invoices.filter(status='cancelled').count(), 1)
        self.assertEqual(invoices.filter(customer__isnull=True).count(), 2)
        self.assertEqual(CustomerPayment.objects.filter(organization=org).count(), 4)
        self.assertIn('8 invoices (1 cancelled), 4 payments', out)

        # Every balance state shows up, and each statement agrees with its balance.
        sellers = list(services.with_balances(StockCustomer.objects.filter(organization=org)))
        self.assertEqual(len(sellers), 5)
        states = {('owes' if s.balance > 0 else 'credit' if s.balance < 0 else 'settled') for s in sellers}
        self.assertEqual(states, {'owes', 'settled', 'credit'})
        for s in sellers:
            st = services.build_customer_statement(s)
            self.assertEqual(Decimal(st['closing_balance']), s.balance, s.name)

    def test_demo_data_stays_inside_the_new_organization(self):
        other = Organization.objects.create(name='Other Shop')
        run('--username', 'shop_trial')
        self.assertFalse(StockItem.objects.filter(organization=other).exists())
        self.assertFalse(StockCustomer.objects.filter(organization=other).exists())
        # An existing org's user cannot see the trial sellers through the API.
        stranger = User.objects.create_user(username='stranger', password='StrongPass1!')
        from accounts.models import UserProfile
        UserProfile.objects.create(user=stranger, organization=other, role='owner', office='algeria')
        c = APIClient()
        c.force_authenticate(user=stranger)
        res = c.get('/api/stock-customers/')
        self.assertEqual(res.status_code, 200)
        self.assertEqual(len(res.data.get('results', res.data)), 0)

    def test_empty_flag_and_explicit_password(self):
        out = run('--username', 'shop_empty', '--password', 'Very-Strong-2026!', '--empty')
        self.assertIn('Very-Strong-2026!', out)
        org = User.objects.get(username='shop_empty').profile.organization
        self.assertFalse(StockItem.objects.filter(organization=org).exists())

    def test_existing_username_is_refused(self):
        run('--username', 'shop_trial', '--empty')
        with self.assertRaises(CommandError):
            run('--username', 'shop_trial')
        self.assertEqual(User.objects.filter(username='shop_trial').count(), 1)

    def test_failure_leaves_nothing_behind(self):
        orgs, users = Organization.objects.count(), User.objects.count()
        with mock.patch('stock.services.record_payment', side_effect=RuntimeError('boom')):
            with self.assertRaises(RuntimeError):
                run('--username', 'shop_fail')
        self.assertEqual((Organization.objects.count(), User.objects.count()), (orgs, users))
        self.assertFalse(StockItem.objects.exists())
