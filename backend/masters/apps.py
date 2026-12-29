from django.apps import AppConfig
from django.db.models.signals import post_migrate, pre_migrate


class Masters(AppConfig):
    name = 'masters'

    def ready(self):
        from . import views_sql
        # The readable views always follow the tables, also after a later change of a table
        pre_migrate.connect(views_sql.drop, sender=self)
        post_migrate.connect(views_sql.create, sender=self)
