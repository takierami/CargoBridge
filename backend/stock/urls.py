from django.urls import include, path
from rest_framework.routers import DefaultRouter

from .views import SalesInvoiceViewSet, StockItemViewSet, StockMovementViewSet

router = DefaultRouter(trailing_slash=True)
router.include_root_view = False
router.register('stock-items', StockItemViewSet, basename='stock-item')
router.register('stock-movements', StockMovementViewSet, basename='stock-movement')
router.register('sales-invoices', SalesInvoiceViewSet, basename='sales-invoice')

urlpatterns = [path('', include(router.urls))]
