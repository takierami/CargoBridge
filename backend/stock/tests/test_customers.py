from decimal import Decimal

from rest_framework.test import APIClient

from accounts.models import UserProfile
from stock.models import StockCustomer
from stock.tests.test_stock import StockTestBase, User, rows


class SellerTestBase(StockTestBase):
    def make_seller(self, **extra):
        payload = {'name': 'Boutique Amine', 'phone': '0555 123', 'city': 'Oran'}
        payload.update(extra)
        res = self.client.post('/api/stock-customers/', payload, format='json')
        self.assertEqual(res.status_code, 201, res.data)
        return res.data

    def seller(self, sid):
        return self.client.get(f'/api/stock-customers/{sid}/').data

    def pay(self, sid, amount, **extra):
        payload = {'customer': sid, 'amount': amount}
        payload.update(extra)
        return self.client.post('/api/customer-payments/', payload, format='json')


class SellerAccountTests(SellerTestBase):
    def test_create_assigns_code_and_zero_balance(self):
        s = self.make_seller()
        self.assertRegex(s['code'], r'^CLT-\d{4}-0001$')
        self.assertEqual(Decimal(s['balance']), Decimal('0'))

    def test_balance_formula(self):
        # opening 1000 + invoice 2×500=1000 (paid 300 at counter) + invoice 400 - payment 600
        s = self.make_seller(opening_balance='1000')
        a = self.make_item(code='A', qty=10, price='500')
        b = self.make_item(code='B', qty=10, price='400')
        r1 = self.invoice([{'item_id': str(a.pk), 'quantity': 2}], customer=s['id'], amount_paid='300')
        self.assertEqual(r1.status_code, 201, r1.data)
        self.invoice([{'item_id': str(b.pk), 'quantity': 1}], customer=s['id'])
        self.assertEqual(self.pay(s['id'], '600').status_code, 201)
        # 1000 + 1000 - 300 + 400 - 600 = 1500
        data = self.seller(s['id'])
        self.assertEqual(Decimal(data['balance']), Decimal('1500.00'))
        self.assertEqual(Decimal(data['invoiced_total']), Decimal('1400.00'))
        self.assertEqual(Decimal(data['paid_total']), Decimal('900.00'))

    def test_invoice_snapshots_seller_details(self):
        s = self.make_seller(name='Chaussures Nour', phone='0661')
        a = self.make_item(code='A', qty=5)
        res = self.invoice([{'item_id': str(a.pk), 'quantity': 1}], customer=s['id'], customer_name='')
        self.assertEqual(res.status_code, 201, res.data)
        self.assertEqual((res.data['customer_name'], res.data['customer_phone']), ('Chaussures Nour', '0661'))
        self.assertEqual(res.data['customer_code'], s['code'])

    def test_save_customer_creates_account_in_same_transaction(self):
        a = self.make_item(code='A', qty=5, price='100')
        res = self.invoice([{'item_id': str(a.pk), 'quantity': 2}], customer_name='Nouveau Client',
                           customer_phone='0770', save_customer=True)
        self.assertEqual(res.status_code, 201, res.data)
        c = StockCustomer.objects.get(name='Nouveau Client')
        self.assertEqual(str(c.pk), str(res.data['customer']))
        self.assertEqual(Decimal(self.seller(c.pk)['balance']), Decimal('200.00'))

    def test_failed_invoice_does_not_create_seller(self):
        a = self.make_item(code='A', qty=1)
        res = self.invoice([{'item_id': str(a.pk), 'quantity': 5}], customer_name='Ghost', save_customer=True)
        self.assertEqual(res.status_code, 400)
        self.assertFalse(StockCustomer.objects.filter(name='Ghost').exists())

    def test_cancelled_invoice_and_void_payment_do_not_count(self):
        s = self.make_seller()
        a = self.make_item(code='A', qty=5, price='100')
        inv = self.invoice([{'item_id': str(a.pk), 'quantity': 3}], customer=s['id']).data
        pay = self.pay(s['id'], '50').data
        self.assertEqual(Decimal(self.seller(s['id'])['balance']), Decimal('250.00'))
        self.client.post(f"/api/sales-invoices/{inv['id']}/cancel/", {}, format='json')
        self.assertEqual(Decimal(self.seller(s['id'])['balance']), Decimal('-50.00'))  # credit
        res = self.client.post(f"/api/customer-payments/{pay['id']}/void/", {'reason': 'typo'}, format='json')
        self.assertEqual(res.status_code, 200, res.data)
        self.assertEqual(Decimal(self.seller(s['id'])['balance']), Decimal('0'))
        self.assertEqual(self.client.post(f"/api/customer-payments/{pay['id']}/void/", {}, format='json').status_code, 400)

    def test_invoice_seller_cannot_be_changed_after_issue(self):
        s1, s2 = self.make_seller(name='One'), self.make_seller(name='Two')
        a = self.make_item(code='A', qty=5)
        inv = self.invoice([{'item_id': str(a.pk), 'quantity': 1}], customer=s1['id']).data
        res = self.client.patch(f"/api/sales-invoices/{inv['id']}/", {'customer': s2['id']}, format='json')
        self.assertEqual(res.status_code, 400)

    def test_payment_validation_and_no_edit_or_delete(self):
        s = self.make_seller()
        self.assertEqual(self.pay(s['id'], '0').status_code, 400)
        self.assertEqual(self.pay(s['id'], '-5').status_code, 400)
        pay = self.pay(s['id'], '10').data
        self.assertRegex(pay['payment_number'], r'^RCP-\d{4}-0001$')
        self.assertEqual(self.client.delete(f"/api/customer-payments/{pay['id']}/").status_code, 405)
        self.assertEqual(self.client.patch(f"/api/customer-payments/{pay['id']}/", {'amount': '1'}, format='json').status_code, 405)

    def test_delete_blocked_while_balance_not_zero(self):
        s = self.make_seller(opening_balance='100')
        self.assertEqual(self.client.delete(f"/api/stock-customers/{s['id']}/").status_code, 400)
        self.pay(s['id'], '100')
        self.assertEqual(self.client.delete(f"/api/stock-customers/{s['id']}/").status_code, 204)
        self.assertEqual(rows(self.client.get('/api/stock-customers/')), [])

    def test_opening_balance_frozen_after_create_but_contact_editable(self):
        s = self.make_seller(opening_balance='100')
        url = f"/api/stock-customers/{s['id']}/"
        self.assertEqual(self.client.patch(url, {'opening_balance': '0'}, format='json').status_code, 400)
        res = self.client.patch(url, {'phone': '0999', 'opening_balance': '100.00'}, format='json')
        self.assertEqual(res.status_code, 200, res.data)
        self.assertEqual((res.data['phone'], res.data['balance']), ('0999', '100.00'))

    def test_owing_filter_and_search(self):
        self.make_seller(name='Owes', opening_balance='10')
        self.make_seller(name='Clear')
        self.assertEqual([r['name'] for r in rows(self.client.get('/api/stock-customers/', {'owing': '1'}))], ['Owes'])
        self.assertEqual([r['name'] for r in rows(self.client.get('/api/stock-customers/', {'q': 'cle'}))], ['Clear'])


class SellerStatementTests(SellerTestBase):
    def test_running_balance_and_period_brought_forward(self):
        s = self.make_seller(opening_balance='100')
        a = self.make_item(code='A', qty=10, price='1000')
        self.invoice([{'item_id': str(a.pk), 'quantity': 1}], customer=s['id'],
                     invoice_date='2026-01-10', amount_paid='200')
        self.pay(s['id'], '300', payment_date='2026-02-05', method='transfer')
        self.invoice([{'item_id': str(a.pk), 'quantity': 2}], customer=s['id'], invoice_date='2026-03-01')

        full = self.client.get(f"/api/stock-customers/{s['id']}/statement/").data
        self.assertEqual([r['type'] for r in full['rows']], ['invoice', 'paid_at_sale', 'payment', 'invoice'])
        self.assertEqual([r['balance'] for r in full['rows']], ['1100.00', '900.00', '600.00', '2600.00'])
        self.assertEqual(full['opening_balance'], '100.00')
        self.assertEqual(full['closing_balance'], '2600.00')
        self.assertEqual(Decimal(full['closing_balance']), Decimal(full['customer']['balance']))
        # Method and units are sent as data (translated by the client), not baked into text.
        self.assertEqual([r['units'] for r in full['rows']], [1, 0, 0, 2])
        self.assertEqual(full['rows'][2]['method'], 'transfer')

        period = self.client.get(f"/api/stock-customers/{s['id']}/statement/", {'from': '2026-02-01', 'to': '2026-02-28'}).data
        self.assertEqual(period['opening_balance'], '900.00')
        self.assertEqual([r['reference'][:3] for r in period['rows']], ['RCP'])
        self.assertEqual(period['closing_balance'], '600.00')

    def test_bad_date_rejected(self):
        s = self.make_seller()
        self.assertEqual(self.client.get(f"/api/stock-customers/{s['id']}/statement/", {'from': 'yesterday'}).status_code, 400)


class SellerIsolationAndRoleTests(SellerTestBase):
    def test_other_org_cannot_see_pay_or_invoice_my_seller(self):
        s = self.make_seller(opening_balance='100')
        other = APIClient()
        other.force_authenticate(user=self.other_user)
        self.assertEqual(rows(other.get('/api/stock-customers/')), [])
        self.assertEqual(other.get(f"/api/stock-customers/{s['id']}/statement/").status_code, 404)
        self.assertEqual(other.post('/api/customer-payments/', {'customer': s['id'], 'amount': '5'}, format='json').status_code, 400)
        self.assertEqual(rows(other.get('/api/customer-payments/')), [])
        other_item_res = other.post('/api/stock-items/', {'code': 'Z', 'name': 'z', 'initial_quantity': 3}, format='json')
        res = other.post('/api/sales-invoices/', {
            'customer': s['id'], 'lines': [{'item_id': other_item_res.data['id'], 'quantity': 1}],
        }, format='json')
        self.assertEqual(res.status_code, 400)
        self.assertEqual(Decimal(self.seller(s['id'])['balance']), Decimal('100.00'))

    def test_readonly_can_view_statement_but_not_write(self):
        s = self.make_seller()
        viewer = User.objects.create_user(username='viewer2', password='StrongPass1!')
        UserProfile.objects.create(user=viewer, organization=self.org, role='readonly', office='algeria')
        c = APIClient()
        c.force_authenticate(user=viewer)
        self.assertEqual(c.get(f"/api/stock-customers/{s['id']}/statement/").status_code, 200)
        self.assertEqual(c.post('/api/stock-customers/', {'name': 'x'}, format='json').status_code, 403)
        self.assertEqual(c.post('/api/customer-payments/', {'customer': s['id'], 'amount': '5'}, format='json').status_code, 403)
        self.assertEqual(c.delete(f"/api/stock-customers/{s['id']}/").status_code, 403)
