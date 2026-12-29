from django.contrib.auth.base_user import AbstractBaseUser, BaseUserManager
from django.contrib.auth.validators import UnicodeUsernameValidator
from django.db import models


class Users(BaseUserManager):
    def create_user(self, username, password=None, **more):
        user = self.model(username=username, **more)
        user.set_password(password)
        user.save(using=self._db)
        return user

    def create_superuser(self, username, password=None):
        return self.create_user(username, password, is_superuser=True)


class User(AbstractBaseUser):
    """The people who can log in. One table, without the groups and permissions that Django would add."""
    username = models.CharField(max_length=150, unique=True, validators=[UnicodeUsernameValidator()], db_column='user_name')
    password = models.CharField(max_length=128, db_column='password_hash')  # never the password itself
    is_superuser = models.BooleanField(default=False, db_column='is_admin')
    is_active = models.BooleanField(default=True, db_column='active')
    last_login = models.DateTimeField(null=True, blank=True)

    USERNAME_FIELD = 'username'
    objects = Users()

    class Meta:
        db_table = 'users'


class Backend:
    """Checks a name and password. Django's own one needs its permission tables."""

    def authenticate(self, request, username=None, password=None):
        user = User.objects.filter(username=username).first()
        if user is None:
            User().set_password(password)  # takes as long as a real check, so nobody can find out which names exist
            return None
        return user if user.check_password(password) and user.is_active else None

    def get_user(self, pk):
        return User.objects.filter(pk=pk, is_active=True).first()
