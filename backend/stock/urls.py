from django.urls import include, path
from rest_framework.routers import DefaultRouter

from .views import (
    CustomerPaymentViewSet,
    SalesInvoiceViewSet,
    StockCustomerViewSet,
    StockItemViewSet,
    StockMovementViewSet,
)

router = DefaultRouter(trailing_slash=True)
router.include_root_view = False
router.register('stock-items', StockItemViewSet, basename='stock-item')
router.register('stock-movements', StockMovementViewSet, basename='stock-movement')
router.register('sales-invoices', SalesInvoiceViewSet, basename='sales-invoice')
router.register('stock-customers', StockCustomerViewSet, basename='stock-customer')
router.register('customer-payments', CustomerPaymentViewSet, basename='customer-payment')

urlpatterns = [path('', include(router.urls))]
