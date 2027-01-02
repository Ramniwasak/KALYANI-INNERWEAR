from django.urls import include, path

from accounts import mail, outside, vendors, views
from masters import views as masters
from purchase import prices
from purchase import vendor as orders
from purchase import views as purchase
from store import views as store

urlpatterns = [
    path('', views.page),
    path('api/me', views.MeView.as_view()),
    path('api/login', views.LoginView.as_view()),
    path('api/login/otp', vendors.OtpView.as_view()),
    path('api/login/again', vendors.OtpAgainView.as_view()),
    path('api/logout', views.LogoutView.as_view()),
    path('api/vendor/password', vendors.VendorPasswordView.as_view()),
    path('api/vendor/orders', orders.MyOrdersView.as_view()),
    path('api/vendor/orders/<str:step>', orders.MyOrderStepView.as_view()),
    path('api/vendor/prices', prices.MyPricesView.as_view()),
    path('api/vendor-prices', prices.PricesView.as_view()),
    path('api/vendor-prices/<str:step>', prices.PriceStepView.as_view()),
    path('api/mail', mail.MailView.as_view()),
    path('api/mail/google', mail.GoogleView.as_view()),
    path('google', mail.signed_in),
    path('api/outside', outside.OutsideView.as_view()),
    path('api/users', views.UsersView.as_view()),
    path('api/users/<int:pk>', views.UserView.as_view()),
    path('api/users/<int:pk>/rights', views.UserRightsView.as_view()),
    path('api/masters', masters.MastersView.as_view()),
    path('api/masters/copy', masters.CopyView.as_view()),
    path('api/masters/vendor/password', masters.VendorPasswordView.as_view()),
    path('api/masters/vendor/file', masters.VendorFileView.as_view()),
    path('api/masters/<str:master>', masters.MasterView.as_view()),
    path('api/masters/<str:master>/delete', masters.DeleteView.as_view()),
    path('api/orders', purchase.OrdersView.as_view()),
    path('api/orders/delete', purchase.OrderDeleteView.as_view()),
    path('api/orders/mail', purchase.OrderMailView.as_view()),
    path('api/orders/<str:step>', purchase.OrderStepView.as_view()),
    path('api/chat/', include('chat.urls')),
    path('api/store/history', store.HistoryView.as_view()),
    path('api/store/roll', store.RollView.as_view()),
    path('api/store/ledger/<str:month>', store.LedgerView.as_view()),
    path('api/store/<str:page>', store.ListView.as_view()),
    path('api/store/<str:page>/<str:step>', store.StepView.as_view()),
]
