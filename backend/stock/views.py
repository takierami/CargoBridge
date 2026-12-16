from django.db import transaction
from django.db.models import F, Q
from django.utils import timezone
from rest_framework import status, viewsets
from rest_framework.decorators import action
from rest_framework.response import Response

from api.permissions import OrgObjectPermission, RoleWritePermission
from api.views import OrgViewSet

from . import services
from .models import CustomerPayment, SalesInvoice, StockCustomer, StockItem, StockMovement
from .serializers import (
    CustomerPaymentSerializer,
    SalesInvoiceSerializer,
    StockCustomerSerializer,
    StockAdjustSerializer,
    StockItemSerializer,
    StockMovementSerializer,
)


def _bad_request(message: str):
    return Response({'error': message}, status=status.HTTP_400_BAD_REQUEST)


class StockItemViewSet(OrgViewSet):
    """
    CRUD for products. quantity is read-only here: use POST /adjust/ or issue an invoice.
    Filters: ?q=<code or name>  ?low=1 (at or below min_quantity)
    """

    queryset = StockItem.objects.all()
    serializer_class = StockItemSerializer
    activity_module = 'stock'

    def get_queryset(self):
        qs = super().get_queryset().filter(is_deleted=False)
        params = self.request.query_params
        q = (params.get('q') or '').strip()
        if q:
            qs = qs.filter(Q(code__icontains=q) | Q(name__icontains=q) | Q(category__icontains=q))
        if params.get('low') in ('1', 'true'):
            qs = qs.filter(quantity__lte=F('min_quantity'))
        return qs.order_by('code')

    def perform_create(self, serializer):
        initial = serializer.validated_data.pop('initial_quantity', 0) or 0
        with transaction.atomic():
            item = serializer.save(organization=self.get_organization())
            if initial > 0:
                item = StockItem.objects.select_for_update().get(pk=item.pk)
                services.apply_movement(
                    item, movement_type='in', delta=initial, user=self.request.user,
                    note='Opening stock',
                )
                serializer.instance = item
        self.log_create(serializer.instance)

    def perform_update(self, serializer):
        serializer.validated_data.pop('initial_quantity', None)
        super().perform_update(serializer)

    def perform_destroy(self, instance):
        from api import activity as activity_mod

        before = activity_mod.snapshot_fields(instance)
        instance.is_deleted = True
        instance.deleted_by = self.request.user
        instance.deleted_at = timezone.now()
        instance.save(update_fields=['is_deleted', 'deleted_by', 'deleted_at', 'updated_at'])
        self.log_destroy(instance, before)

    @action(detail=False, methods=['get'], url_path='by-code')
    def by_code(self, request):
        """Exact, case-insensitive code lookup (barcode scanners, quick search + Enter)."""
        code = (request.query_params.get('code') or '').strip()
        if not code:
            return _bad_request('code is required')
        item = (
            StockItem.objects.filter(
                organization=self.get_organization(), is_deleted=False, code__iexact=code,
            ).first()
        )
        if item is None:
            return Response({'error': f'No product with code {code}'}, status=status.HTTP_404_NOT_FOUND)
        return Response(StockItemSerializer(item, context={'request': request}).data)

    @action(detail=True, methods=['post'])
    def adjust(self, request, pk=None):
        """Body: {mode: in|out|set, quantity, note?}"""
        item = self.get_object()
        payload = StockAdjustSerializer(data=request.data)
        payload.is_valid(raise_exception=True)
        before = {'quantity': item.quantity}
        try:
            movement = services.adjust_stock(
                item.pk,
                organization=self.get_organization(),
                user=request.user,
                **payload.validated_data,
            )
        except services.StockError as exc:
            return _bad_request(str(exc))
        item.refresh_from_db()
        self.log_update(item, before)
        return Response({
            'item': StockItemSerializer(item, context={'request': request}).data,
            'movement': StockMovementSerializer(movement).data,
        })

    @action(detail=True, methods=['get'])
    def movements(self, request, pk=None):
        item = self.get_object()
        qs = item.movements.select_related('invoice', 'user', 'item')[:200]
        return Response(StockMovementSerializer(qs, many=True).data)


class StockMovementViewSet(viewsets.ReadOnlyModelViewSet):
    """Read-only ledger. Filters: ?item=<uuid>  ?type=<movement_type>"""

    permission_classes = [RoleWritePermission, OrgObjectPermission]
    serializer_class = StockMovementSerializer

    def get_queryset(self):
        org = self.request.user.profile.organization
        qs = StockMovement.objects.filter(organization=org).select_related('item', 'invoice', 'user')
        params = self.request.query_params
        if params.get('item'):
            qs = qs.filter(item_id=params['item'])
        if params.get('type'):
            qs = qs.filter(movement_type=params['type'])
        return qs.order_by('-created_at')


class SalesInvoiceViewSet(OrgViewSet):
    """
    Factures. POST creates and deducts stock atomically. There is no DELETE:
    POST /{id}/cancel/ returns the stock and keeps the record for the audit trail.
    Filters: ?agent=<uuid>  ?status=issued|cancelled  ?q=<number or customer>
    """

    queryset = SalesInvoice.objects.select_related('agent', 'customer').prefetch_related('items')
    serializer_class = SalesInvoiceSerializer
    activity_module = 'stock'
    http_method_names = ['get', 'post', 'patch', 'head', 'options']

    def get_queryset(self):
        qs = super().get_queryset()
        params = self.request.query_params
        if params.get('agent'):
            qs = qs.filter(agent_id=params['agent'])
        if params.get('customer'):
            qs = qs.filter(customer_id=params['customer'])
        if params.get('status'):
            qs = qs.filter(status=params['status'])
        q = (params.get('q') or '').strip()
        if q:
            qs = qs.filter(
                Q(invoice_number__icontains=q) | Q(customer_name__icontains=q)
                | Q(customer_phone__icontains=q)
            )
        return qs.order_by('-created_at')

    def create(self, request, *args, **kwargs):
        serializer = self.get_serializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = dict(serializer.validated_data)
        data['lines'] = [
            {
                'item_id': str(line['item_id']),
                'quantity': line['quantity'],
                'unit_price': line.get('unit_price'),
            }
            for line in data.get('lines', [])
        ]
        try:
            invoice = services.issue_invoice(
                organization=self.get_organization(), user=request.user, data=data,
            )
        except services.StockError as exc:
            return _bad_request(str(exc))
        self.log_create(invoice)
        invoice = self.get_queryset().get(pk=invoice.pk)
        return Response(self.get_serializer(invoice).data, status=status.HTTP_201_CREATED)

    @action(detail=True, methods=['post'])
    def cancel(self, request, pk=None):
        invoice = self.get_object()
        before = {'status': invoice.status}
        try:
            invoice = services.cancel_invoice(
                invoice.pk,
                organization=self.get_organization(),
                user=request.user,
                reason=(request.data.get('reason') or '').strip()[:200],
            )
        except services.StockError as exc:
            return _bad_request(str(exc))
        self.log_update(invoice, before, action='status_change')
        invoice = self.get_queryset().get(pk=invoice.pk)
        return Response(self.get_serializer(invoice).data)


def _parse_date(value):
    from django.utils.dateparse import parse_date

    if not value:
        return None
    parsed = parse_date(value)
    if parsed is None:
        raise services.StockError(f'Invalid date: {value!r} (expected YYYY-MM-DD).')
    return parsed


class StockCustomerViewSet(OrgViewSet):
    """
    Sellers (customer accounts). Every row carries its live balance.
    Filters: ?q=<name/phone/code/city>  ?owing=1 (balance > 0)
    DELETE is refused while the balance is not zero.
    """

    queryset = StockCustomer.objects.all()
    serializer_class = StockCustomerSerializer
    activity_module = 'stock'

    def get_queryset(self):
        from django.db.models import Max, OuterRef, Subquery

        qs = super().get_queryset().filter(is_deleted=False)
        last_inv = (
            SalesInvoice.objects.filter(customer=OuterRef('pk'), status='issued')
            .order_by().values('customer').annotate(m=Max('invoice_date')).values('m')
        )
        qs = services.with_balances(qs).annotate(last_invoice_date=Subquery(last_inv))
        params = self.request.query_params
        q = (params.get('q') or '').strip()
        if q:
            qs = qs.filter(
                Q(name__icontains=q) | Q(phone__icontains=q) | Q(code__icontains=q) | Q(city__icontains=q)
            )
        if params.get('owing') in ('1', 'true'):
            qs = qs.filter(balance__gt=0)
        return qs.order_by('name')

    def _fresh(self, pk):
        return self.get_serializer(self.get_queryset().get(pk=pk)).data

    def create(self, request, *args, **kwargs):
        serializer = self.get_serializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        try:
            customer = services.create_customer(
                organization=self.get_organization(), data=serializer.validated_data,
            )
        except services.StockError as exc:
            return _bad_request(str(exc))
        self.log_create(customer)
        return Response(self._fresh(customer.pk), status=status.HTTP_201_CREATED)

    def update(self, request, *args, **kwargs):
        super().update(request, *args, **kwargs)
        return Response(self._fresh(kwargs['pk']))

    def destroy(self, request, *args, **kwargs):
        from api import activity as activity_mod

        customer = self.get_object()
        before = activity_mod.snapshot_fields(customer)
        try:
            services.soft_delete_customer(customer, user=request.user)
        except services.StockError as exc:
            return _bad_request(str(exc))
        self.log_destroy(customer, before)
        return Response(status=status.HTTP_204_NO_CONTENT)

    @action(detail=True, methods=['get'])
    def statement(self, request, pk=None):
        """?from=YYYY-MM-DD&to=YYYY-MM-DD (both optional)."""
        customer = self.get_object()
        try:
            data = services.build_customer_statement(
                customer,
                date_from=_parse_date(request.query_params.get('from')),
                date_to=_parse_date(request.query_params.get('to')),
            )
        except services.StockError as exc:
            return _bad_request(str(exc))
        data['customer'] = self.get_serializer(customer).data
        return Response(data)


class CustomerPaymentViewSet(OrgViewSet):
    """
    Money received on a seller's account. Create + list only; mistakes are voided
    (POST /{id}/void/) so the statement keeps a full trail. Filter: ?customer=<uuid>
    """

    queryset = CustomerPayment.objects.select_related('customer')
    serializer_class = CustomerPaymentSerializer
    activity_module = 'stock'
    http_method_names = ['get', 'post', 'head', 'options']

    def get_queryset(self):
        qs = super().get_queryset()
        if self.request.query_params.get('customer'):
            qs = qs.filter(customer_id=self.request.query_params['customer'])
        return qs.order_by('-payment_date', '-created_at')

    def create(self, request, *args, **kwargs):
        serializer = self.get_serializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = dict(serializer.validated_data)
        try:
            payment = services.record_payment(
                organization=self.get_organization(),
                customer=data.pop('customer'),
                user=request.user,
                data=data,
            )
        except services.StockError as exc:
            return _bad_request(str(exc))
        self.log_create(payment)
        return Response(self.get_serializer(payment).data, status=status.HTTP_201_CREATED)

    @action(detail=True, methods=['post'])
    def void(self, request, pk=None):
        payment = self.get_object()
        try:
            payment = services.void_payment(
                payment.pk, organization=self.get_organization(), user=request.user,
                reason=(request.data.get('reason') or '').strip(),
            )
        except services.StockError as exc:
            return _bad_request(str(exc))
        self.log_update(payment, {'is_void': False}, action='status_change')
        return Response(self.get_serializer(payment).data)
