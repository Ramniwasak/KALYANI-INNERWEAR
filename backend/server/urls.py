from django.urls import path

from accounts import views
from masters import views as masters
from purchase import views as purchase

urlpatterns = [
    path('', views.page),
    path('api/me', views.MeView.as_view()),
    path('api/login', views.LoginView.as_view()),
    path('api/logout', views.LogoutView.as_view()),
    path('api/users', views.UsersView.as_view()),
    path('api/users/<int:pk>', views.UserView.as_view()),
    path('api/users/<int:pk>/rights', views.UserRightsView.as_view()),
    path('api/masters', masters.MastersView.as_view()),
    path('api/masters/copy', masters.CopyView.as_view()),
    path('api/masters/<str:master>', masters.MasterView.as_view()),
    path('api/masters/<str:master>/delete', masters.DeleteView.as_view()),
    path('api/orders', purchase.OrdersView.as_view()),
    path('api/orders/delete', purchase.OrderDeleteView.as_view()),
    path('api/orders/<str:step>', purchase.OrderStepView.as_view()),
]
