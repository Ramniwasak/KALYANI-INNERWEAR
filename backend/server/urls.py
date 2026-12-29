from django.urls import path

from accounts import views

urlpatterns = [
    path('', views.page),
    path('api/me', views.MeView.as_view()),
    path('api/login', views.LoginView.as_view()),
    path('api/logout', views.LogoutView.as_view()),
    path('api/users', views.UsersView.as_view()),
    path('api/users/<int:pk>', views.UserView.as_view()),
]
