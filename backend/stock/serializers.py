from rest_framework import serializers

from api.mixins import OrgScopedSerializerMixin
from api.models import Agent

from .models import SalesInvoice, SalesInvoiceItem, StockItem, StockMovement


class StockItemSerializer(serializers.ModelSerializer):
    # Opening stock on create only; afterwards quantity changes via /adjust/ or invoices.
    initial_quantity = serializers.IntegerField(write_only=True, required=False, min_value=0)
    is_low_stock = serializers.SerializerMethodField()

    class Meta:
        model = StockItem
        fields = '__all__'
        read_only_fields = [
            'id', 'organization', 'quantity', 'is_deleted', 'deleted_by', 'deleted_at',
            'created_at', 'updated_at',
        ]

    def get_is_low_stock(self, obj) -> bool:
        return obj.quantity <= obj.min_quantity

    def validate_code(self, value):
        code = (value or '').strip().upper()
        if not code:
            raise serializers.ValidationError('Code is required.')
        request = self.context.get('request')
        org = getattr(getattr(getattr(request, 'user', None), 'profile', None), 'organization', None)
        if org is not None:
            qs = StockItem.objects.filter(organization=org, is_deleted=False, code__iexact=code)
            if self.instance is not None:
                qs = qs.exclude(pk=self.instance.pk)
            if qs.exists():
                raise serializers.ValidationError(f'A product with code {code} already exists.')
        return code

    def validate_name(self, value):
        value = (value or '').strip()
        if not value:
            raise serializers.ValidationError('Name is required.')
        return value

    def validate(self, attrs):
        attrs = super().validate(attrs)
        for f in ('cost_price', 'sale_price'):
            if attrs.get(f) is not None and attrs[f] < 0:
                raise serializers.ValidationError({f: 'Price cannot be negative.'})
        if attrs.get('min_quantity') is not None and attrs['min_quantity'] < 0:
            raise serializers.ValidationError({'min_quantity': 'Cannot be negative.'})
        return attrs


class StockMovementSerializer(serializers.ModelSerializer):
    item_code = serializers.CharField(source='item.code', read_only=True)
    item_name = serializers.CharField(source='item.name', read_only=True)
    invoice_number = serializers.CharField(source='invoice.invoice_number', read_only=True, default='')
    user_name = serializers.SerializerMethodField()

    class Meta:
        model = StockMovement
        fields = [
            'id', 'item', 'item_code', 'item_name', 'movement_type', 'quantity', 'balance_after',
            'invoice', 'invoice_number', 'note', 'user_name', 'created_at',
        ]
        read_only_fields = fields

    def get_user_name(self, obj):
        u = obj.user
        if not u:
            return ''
        return (u.get_full_name() or '').strip() or u.username


class StockAdjustSerializer(serializers.Serializer):
    mode = serializers.ChoiceField(choices=['in', 'out', 'set'])
    quantity = serializers.IntegerField()
    note = serializers.CharField(required=False, allow_blank=True, max_length=255, default='')


class SalesInvoiceItemSerializer(serializers.ModelSerializer):
    class Meta:
        model = SalesInvoiceItem
        fields = ['id', 'item', 'code', 'name', 'quantity', 'unit_price', 'line_total']
        read_only_fields = fields


class SalesInvoiceLineInput(serializers.Serializer):
    item_id = serializers.UUIDField()
    quantity = serializers.IntegerField(min_value=1)
    unit_price = serializers.DecimalField(
        max_digits=14, decimal_places=2, required=False, allow_null=True, min_value=0,
    )


class SalesInvoiceSerializer(OrgScopedSerializerMixin, serializers.ModelSerializer):
    """
    Create: send customer fields + `lines`; the service computes every amount.
    Update: only customer contact, agent link, notes and amount_paid can change.
    """

    ORG_FK_FIELDS = {'agent': Agent}

    items = SalesInvoiceItemSerializer(many=True, read_only=True)
    lines = SalesInvoiceLineInput(many=True, write_only=True, required=False)
    agent_name = serializers.SerializerMethodField()
    balance_due = serializers.SerializerMethodField()

    class Meta:
        model = SalesInvoice
        fields = '__all__'
        read_only_fields = [
            'id', 'organization', 'invoice_number', 'subtotal', 'total', 'status',
            'created_by', 'cancelled_by', 'cancelled_at', 'created_at', 'updated_at',
        ]
        extra_kwargs = {'invoice_date': {'required': False}}

    def get_agent_name(self, obj):
        return obj.agent.name if obj.agent_id else ''

    def get_balance_due(self, obj):
        return str(obj.total - obj.amount_paid)

    def validate(self, attrs):
        attrs = super().validate(attrs)
        if self.instance is None and not attrs.get('lines'):
            raise serializers.ValidationError({'lines': 'Add at least one product.'})
        if self.instance is not None:
            # Lines and money are frozen after issue; cancel + re-issue to change them.
            for frozen in ('lines', 'discount', 'currency', 'invoice_date'):
                if frozen in attrs:
                    raise serializers.ValidationError(
                        {frozen: 'Cannot be changed after the invoice is issued. Cancel it and create a new one.'}
                    )
            if self.instance.status == 'cancelled':
                raise serializers.ValidationError('A cancelled invoice cannot be edited.')
            paid = attrs.get('amount_paid')
            if paid is not None and (paid < 0 or paid > self.instance.total):
                raise serializers.ValidationError(
                    {'amount_paid': 'Must be between 0 and the invoice total.'}
                )
        return attrs
