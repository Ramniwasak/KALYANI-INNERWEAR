from django.urls import path

from . import live, views

urlpatterns = [
    path('ticket', views.TicketView.as_view()),
    path('socket', live.open_socket),
    path('live', views.LiveView.as_view()),
    path('list', views.ListView.as_view()),
    path('open', views.OpenView.as_view()),
    path('messages', views.MessagesView.as_view()),
    path('send', views.SendView.as_view()),
    path('read', views.ReadView.as_view()),
    path('typing/<int:pk>', views.typing),
    path('find', views.FindView.as_view()),
    path('edit', views.EditView.as_view()),
    path('delete', views.DeleteView.as_view()),
    path('react', views.ReactView.as_view()),
    path('pin', views.PinView.as_view()),
    path('forward', views.ForwardView.as_view()),
    path('picture', views.PictureView.as_view()),
    path('keep', views.KeepView.as_view()),
    path('mark', views.MarkView.as_view()),
    path('documents', views.DocumentsView.as_view()),
    path('documents/file', views.FileView.as_view()),
    path('documents/<str:step>', views.DocumentStepView.as_view()),
    path('settings', views.SettingsView.as_view()),
    path('report', views.ReportView.as_view()),
]
