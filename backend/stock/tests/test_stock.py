from decimal import Decimal

from django.contrib.auth import get_user_model
from django.db.models import Sum
from django.test import TestCase
from django.utils import timezone
from rest_framework.test import APIClient

from accounts.models import Organization, UserProfile
from api.models import Agent
from stock.models import SalesInvoice, StockItem, StockMovement

User = get_user_model()


def rows(res):
    return res.data.get('results', res.data) if isinstance(res.data, dict) else res.data


class StockTestBase(TestCase):
    def setUp(self):
        self.org = Organization.objects.create(name='Shoe Shop')
        self.other_org = Organization.objects.create(name='Other Shop')
        self.user = User.objects.create_user(username='shop_admin', password='StrongPass1!')
        UserProfile.objects.create(user=self.user, organization=self.org, role='admin', office='algeria')
        self.other_user = User.objects.create_user(username='other_admin', password='StrongPass1!')
        UserProfile.objects.create(
            user=self.other_user, organization=self.other_org, role='admin', office='algeria',
        )
        self.agent = Agent.objects.create(
            organization=self.org, name='Karim', phone='+213-1', passport='P-1', country='DZ',
        )
        self.client = APIClient()
        self.client.force_authenticate(user=self.user)

    def make_item(self, code='SH-100', qty=10, price='2500.00', **extra):
        payload = {'code': code, 'name': f'Shoe {code}', 'sale_price': price, 'initial_quantity': qty}
        payload.update(extra)
        res = self.client.post('/api/stock-items/', payload, format='json')
        self.assertEqual(res.status_code, 201, res.data)
        return StockItem.objects.get(pk=res.data['id'])

    def assert_ledger_consistent(self, item):
        item.refresh_from_db()
        total = StockMovement.objects.filter(item=item).aggregate(s=Sum('quantity'))['s'] or 0
        self.assertEqual(item.quantity, total, 'cached quantity must equal the movement ledger')

    def invoice(self, lines, **extra):
        payload = {'customer_name': 'Boutique Amine', 'lines': lines}
        payload.update(extra)
        return self.client.post('/api/sales-invoices/', payload, format='json')


class StockItemTests(StockTestBase):
    def test_create_with_opening_stock_writes_movement(self):
        item = self.make_item(qty=12)
        self.assertEqual(item.quantity, 12)
        mv = StockMovement.objects.get(item=item)
        self.assertEqual((mv.movement_type, mv.quantity, mv.balance_after), ('in', 12, 12))
        self.assert_ledger_consistent(item)

    def test_code_is_normalised_and_unique_case_insensitive(self):
        item = self.make_item(code=' sh-200 ')
        self.assertEqual(item.code, 'SH-200')
        dup = self.client.post('/api/stock-items/', {'code': 'Sh-200', 'name': 'x'}, format='json')
        self.assertEqual(dup.status_code, 400)

    def test_code_reusable_after_soft_delete(self):
        item = self.make_item(code='SH-300')
        self.assertEqual(self.client.delete(f'/api/stock-items/{item.pk}/').status_code, 204)
        item.refresh_from_db()
        self.assertTrue(item.is_deleted)
        self.make_item(code='SH-300')

    def test_quantity_cannot_be_patched_directly(self):
        item = self.make_item(qty=5)
        res = self.client.patch(f'/api/stock-items/{item.pk}/', {'quantity': 999, 'name': 'Renamed'}, format='json')
        self.assertEqual(res.status_code, 200, res.data)
        item.refresh_from_db()
        self.assertEqual((item.quantity, item.name), (5, 'Renamed'))

    def test_by_code_lookup_and_search(self):
        self.make_item(code='NIKE-42')
        self.make_item(code='ADIDAS-40')
        res = self.client.get('/api/stock-items/by-code/', {'code': 'nike-42'})
        self.assertEqual(res.status_code, 200)
        self.assertEqual(res.data['code'], 'NIKE-42')
        self.assertEqual(self.client.get('/api/stock-items/by-code/', {'code': 'nope'}).status_code, 404)
        found = rows(self.client.get('/api/stock-items/', {'q': 'adi'}))
        self.assertEqual([r['code'] for r in found], ['ADIDAS-40'])

    def test_low_stock_filter(self):
        self.make_item(code='LOW', qty=2, min_quantity=5)
        self.make_item(code='OK', qty=20, min_quantity=5)
        found = rows(self.client.get('/api/stock-items/', {'low': '1'}))
        self.assertEqual([r['code'] for r in found], ['LOW'])
        self.assertTrue(found[0]['is_low_stock'])

    def test_adjust_in_out_set(self):
        item = self.make_item(qty=10)
        url = f'/api/stock-items/{item.pk}/adjust/'
        self.assertEqual(self.client.post(url, {'mode': 'in', 'quantity': 5}, format='json').data['item']['quantity'], 15)
        self.assertEqual(self.client.post(url, {'mode': 'out', 'quantity': 3}, format='json').data['item']['quantity'], 12)
        res = self.client.post(url, {'mode': 'set', 'quantity': 7, 'note': 'inventory count'}, format='json')
        self.assertEqual(res.data['item']['quantity'], 7)
        self.assertEqual(res.data['movement']['movement_type'], 'adjust')
        self.assertEqual(res.data['movement']['quantity'], -5)
        self.assert_ledger_consistent(item)

    def test_adjust_out_more_than_stock_rejected_and_unchanged(self):
        item = self.make_item(qty=3)
        res = self.client.post(f'/api/stock-items/{item.pk}/adjust/', {'mode': 'out', 'quantity': 4}, format='json')
        self.assertEqual(res.status_code, 400)
        item.refresh_from_db()
        self.assertEqual(item.quantity, 3)
        self.assert_ledger_consistent(item)

    def test_movements_endpoint(self):
        item = self.make_item(qty=4)
        self.client.post(f'/api/stock-items/{item.pk}/adjust/', {'mode': 'in', 'quantity': 1}, format='json')
        res = self.client.get(f'/api/stock-items/{item.pk}/movements/')
        self.assertEqual([m['movement_type'] for m in res.data], ['in', 'in'])


class SalesInvoiceTests(StockTestBase):
    def test_issue_deducts_stock_and_computes_totals_server_side(self):
        a = self.make_item(code='A', qty=10, price='1000.00')
        b = self.make_item(code='B', qty=5, price='300.00')
        res = self.invoice(
            [
                {'item_id': str(a.pk), 'quantity': 2},                          # default sale price
                {'item_id': str(b.pk), 'quantity': 3, 'unit_price': '250.00'},  # negotiated price
            ],
            discount='50', amount_paid='1000', total='1',  # client "total" must be ignored
            agent=str(self.agent.pk),
        )
        self.assertEqual(res.status_code, 201, res.data)
        self.assertRegex(res.data['invoice_number'], rf'^FAC-{timezone.now().year}-\d{{4}}$')
        self.assertEqual(Decimal(res.data['subtotal']), Decimal('2750.00'))
        self.assertEqual(Decimal(res.data['total']), Decimal('2700.00'))
        self.assertEqual(Decimal(res.data['balance_due']), Decimal('1700.00'))
        self.assertEqual(res.data['agent_name'], 'Karim')
        self.assertEqual(len(res.data['items']), 2)
        a.refresh_from_db()
        b.refresh_from_db()
        self.assertEqual((a.quantity, b.quantity), (8, 2))
        self.assert_ledger_consistent(a)
        self.assert_ledger_consistent(b)
        sale = StockMovement.objects.get(item=a, movement_type='sale')
        self.assertEqual(str(sale.invoice_id), res.data['id'])

    def test_insufficient_stock_rejects_whole_invoice(self):
        a = self.make_item(code='A', qty=10)
        b = self.make_item(code='B', qty=1)
        res = self.invoice([
            {'item_id': str(a.pk), 'quantity': 2},
            {'item_id': str(b.pk), 'quantity': 2},
        ])
        self.assertEqual(res.status_code, 400)
        self.assertIn('B', res.data['error'])
        a.refresh_from_db()
        self.assertEqual(a.quantity, 10, 'no partial deduction')
        self.assertFalse(SalesInvoice.objects.exists())

    def test_duplicate_lines_are_summed_for_stock_check(self):
        a = self.make_item(code='A', qty=3)
        res = self.invoice([
            {'item_id': str(a.pk), 'quantity': 2},
            {'item_id': str(a.pk), 'quantity': 2},
        ])
        self.assertEqual(res.status_code, 400)

    def test_requires_lines_and_valid_money(self):
        a = self.make_item(code='A', qty=3, price='100')
        self.assertEqual(self.invoice([]).status_code, 400)
        self.assertEqual(self.invoice([{'item_id': str(a.pk), 'quantity': 1}], discount='500').status_code, 400)
        self.assertEqual(self.invoice([{'item_id': str(a.pk), 'quantity': 1}], amount_paid='101').status_code, 400)
        a.refresh_from_db()
        self.assertEqual(a.quantity, 3)

    def test_cancel_returns_stock_once(self):
        a = self.make_item(code='A', qty=5)
        inv = self.invoice([{'item_id': str(a.pk), 'quantity': 4}]).data
        url = f"/api/sales-invoices/{inv['id']}/cancel/"
        res = self.client.post(url, {'reason': 'customer changed mind'}, format='json')
        self.assertEqual(res.status_code, 200, res.data)
        self.assertEqual(res.data['status'], 'cancelled')
        a.refresh_from_db()
        self.assertEqual(a.quantity, 5)
        self.assert_ledger_consistent(a)
        self.assertEqual(self.client.post(url, {}, format='json').status_code, 400)
        a.refresh_from_db()
        self.assertEqual(a.quantity, 5, 'double cancel must not double-restock')

    def test_patch_payment_and_agent_but_lines_frozen(self):
        a = self.make_item(code='A', qty=5, price='100')
        inv = self.invoice([{'item_id': str(a.pk), 'quantity': 2}]).data
        url = f"/api/sales-invoices/{inv['id']}/"
        res = self.client.patch(url, {'amount_paid': '200', 'agent': str(self.agent.pk)}, format='json')
        self.assertEqual(res.status_code, 200, res.data)
        self.assertEqual(Decimal(res.data['balance_due']), Decimal('0'))
        self.assertEqual(self.client.patch(url, {'amount_paid': '201'}, format='json').status_code, 400)
        self.assertEqual(self.client.patch(url, {'discount': '10'}, format='json').status_code, 400)

    def test_delete_not_allowed(self):
        a = self.make_item(code='A', qty=5)
        inv = self.invoice([{'item_id': str(a.pk), 'quantity': 1}]).data
        self.assertEqual(self.client.delete(f"/api/sales-invoices/{inv['id']}/").status_code, 405)

    def test_filter_by_agent(self):
        a = self.make_item(code='A', qty=5)
        self.invoice([{'item_id': str(a.pk), 'quantity': 1}], agent=str(self.agent.pk))
        self.invoice([{'item_id': str(a.pk), 'quantity': 1}])
        found = rows(self.client.get('/api/sales-invoices/', {'agent': str(self.agent.pk)}))
        self.assertEqual(len(found), 1)


class StockIsolationAndRoleTests(StockTestBase):
    def test_other_org_cannot_see_or_sell_my_stock(self):
        a = self.make_item(code='A', qty=5)
        other = APIClient()
        other.force_authenticate(user=self.other_user)
        self.assertEqual(rows(other.get('/api/stock-items/')), [])
        self.assertEqual(other.get(f'/api/stock-items/{a.pk}/').status_code, 404)
        self.assertEqual(other.get('/api/stock-items/by-code/', {'code': 'A'}).status_code, 404)
        res = other.post('/api/sales-invoices/', {
            'customer_name': 'x', 'lines': [{'item_id': str(a.pk), 'quantity': 1}],
        }, format='json')
        self.assertEqual(res.status_code, 400)
        a.refresh_from_db()
        self.assertEqual(a.quantity, 5)

    def test_cannot_link_agent_from_other_org(self):
        a = self.make_item(code='A', qty=5)
        foreign_agent = Agent.objects.create(
            organization=self.other_org, name='X', phone='+213-9', passport='P-9', country='DZ',
        )
        res = self.invoice([{'item_id': str(a.pk), 'quantity': 1}], agent=str(foreign_agent.pk))
        self.assertEqual(res.status_code, 400)

    def test_readonly_role_cannot_write(self):
        a = self.make_item(code='A', qty=5)
        viewer = User.objects.create_user(username='viewer', password='StrongPass1!')
        UserProfile.objects.create(user=viewer, organization=self.org, role='readonly', office='algeria')
        c = APIClient()
        c.force_authenticate(user=viewer)
        self.assertEqual(c.get('/api/stock-items/').status_code, 200)
        self.assertEqual(c.post(f'/api/stock-items/{a.pk}/adjust/', {'mode': 'in', 'quantity': 1}, format='json').status_code, 403)
        self.assertEqual(c.post('/api/sales-invoices/', {'customer_name': 'x', 'lines': []}, format='json').status_code, 403)


class StockDeletionSafetyTests(StockTestBase):
    """Regression: the ledger must block deleting one product, never deleting a whole org."""

    def _sell_once(self):
        a = self.make_item(code='A', qty=5)
        res = self.invoice([{'item_id': str(a.pk), 'quantity': 1}], agent=str(self.agent.pk))
        self.assertEqual(res.status_code, 201, res.data)
        return a

    def test_hard_deleting_item_with_history_is_blocked(self):
        from django.db.models import RestrictedError

        a = self._sell_once()
        with self.assertRaises(RestrictedError):
            StockItem.objects.filter(pk=a.pk).delete()

    def test_organization_delete_cascades_through_stock(self):
        self._sell_once()
        self.org.delete()
        self.assertFalse(StockItem.objects.exists())
        self.assertFalse(StockMovement.objects.exists())
        self.assertFalse(SalesInvoice.objects.exists())

    def test_org_data_reset_clears_stock(self):
        from django.test import override_settings

        self._sell_once()
        with override_settings(ALLOW_DATA_RESET=True):
            res = self.client.post('/api/reset/')
        self.assertEqual(res.status_code, 200, getattr(res, 'data', None))
        self.assertFalse(StockItem.objects.filter(organization=self.org).exists())
        self.assertFalse(SalesInvoice.objects.filter(organization=self.org).exists())
