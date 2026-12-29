from django.urls import path

from accounts import views
from masters import views as masters

urlpatterns = [
    path('', views.page),
    path('api/me', views.MeView.as_view()),
    path('api/login', views.LoginView.as_view()),
    path('api/logout', views.LogoutView.as_view()),
    path('api/users', views.UsersView.as_view()),
    path('api/users/<int:pk>', views.UserView.as_view()),
    path('api/masters', masters.MastersView.as_view()),
    path('api/masters/copy', masters.CopyView.as_view()),
    path('api/masters/<str:master>', masters.MasterView.as_view()),
    path('api/masters/<str:master>/history/<path:code>', masters.HistoryView.as_view()),
]
