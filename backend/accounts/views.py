"""Login, logout and the list of people who may log in.

Every new API view needs a login by itself (see REST_FRAMEWORK in settings.py).
Only MeView and LoginView are open, because they are used before the login.
"""
from django.conf import settings
from django.contrib.auth import authenticate, get_user_model, login, logout, update_session_auth_hash
from django.contrib.auth.password_validation import validate_password
from django.core.cache import cache
from django.core.exceptions import ValidationError
from django.db import IntegrityError, connection, transaction
from django.http import HttpResponse, JsonResponse
from django.middleware.csrf import get_token
from django.shortcuts import get_object_or_404
from django.utils import timezone
from django.utils.decorators import method_decorator
from django.views.decorators.csrf import csrf_protect
from rest_framework.permissions import AllowAny, BasePermission
from rest_framework.response import Response
from rest_framework.views import APIView

from .models import UserRight
from .rights import ALL, COLUMNS, PAGES, complete, my_rights, rights_of

User = get_user_model()


class Health:
    """Answers the hosting's health check before the https and host checks."""

    def __init__(self, get_response):
        self.get_response = get_response

    def __call__(self, request):
        if request.path != '/health':
            return self.get_response(request)
        with connection.cursor() as cursor:
            cursor.execute('select 1')
        return JsonResponse({'ok': True, 'version': settings.APP_VERSION})


def page(request):
    """The empty shell of the screens. It holds no data; data comes only from the API after login."""
    if not settings.WEB.exists():
        return HttpResponse('Run `npm run build:server` in frontend/ first.', status=503)
    response = HttpResponse((settings.WEB / 'index.html').read_bytes())
    response['Cache-Control'] = 'no-cache'
    return response


class Refused(Exception):
    def __init__(self, message, status=400):
        super().__init__(message)
        self.message, self.status = message, status


class Base(APIView):
    def initial(self, request, *args, **kwargs):
        super().initial(request, *args, **kwargs)
        if request.method in ('POST', 'PUT', 'PATCH', 'DELETE') and not isinstance(request.data, dict):
            raise Refused('Wrong data')

    def handle_exception(self, error):
        if isinstance(error, Refused):
            return Response({'message': error.message}, status=error.status)
        return super().handle_exception(error)


def clean_name(value):
    """User names are kept in small letters, because phones write the first letter big."""
    return str(value or '').strip().lower()


def me_json(user):
    return {'user': user.get_username(), 'admin': user.is_superuser, 'rights': my_rights(user)}


class MeView(Base):
    """Who is logged in. Also gives the browser the csrf cookie that the login needs."""
    permission_classes = [AllowAny]

    def get(self, request):
        get_token(request)
        return Response(me_json(request.user) if request.user.is_authenticated else {'user': None, 'admin': False, 'rights': {}})


@method_decorator(csrf_protect, name='dispatch')
class LoginView(Base):
    permission_classes = [AllowAny]
    TRIES, WAIT = 8, 15 * 60

    def post(self, request):
        name = clean_name(request.data.get('user'))[:150]
        key = 'login:' + name.encode().hex()
        tries = cache.get(key, 0)
        if tries >= self.TRIES:
            raise Refused('Too many wrong tries. Wait 15 minutes.', 429)
        # authenticate() also refuses a user who is turned off, with the same answer
        user = authenticate(request, username=name, password=str(request.data.get('password') or ''))
        if not user:
            cache.set(key, tries + 1, self.WAIT)
            raise Refused('User name or password is wrong.')
        cache.delete(key)
        login(request, user)
        return Response(me_json(user))


class LogoutView(Base):
    def post(self, request):
        logout(request)
        return Response({})


class IsAdmin(BasePermission):
    def has_permission(self, request, view):
        return bool(request.user and request.user.is_authenticated and request.user.is_superuser)


def managed_pages(user):
    """The pages whose rights this person may give to others."""
    return [page for page, has in my_rights(user).items() if 'admin' in has]


class ManagesUsers(BasePermission):
    """The main admin, or the admin of at least one page."""

    def has_permission(self, request, view):
        return bool(request.user and request.user.is_authenticated and managed_pages(request.user))


def user_json(user, rights=None):
    return {'id': user.pk, 'name': user.get_username(), 'admin': user.is_superuser, 'active': user.is_active,
            'lastLogin': user.last_login, 'rights': rights or {}}


def set_password(user, password):
    password = str(password or '')
    try:
        validate_password(password, user)
    except ValidationError as error:
        raise Refused(' '.join(error.messages))
    user.set_password(password)


class UsersView(Base):
    def get_permissions(self):
        return [ManagesUsers() if self.request.method == 'GET' else IsAdmin()]

    def get(self, request):
        """The admin of some pages sees the other users, and only their rights on those pages."""
        users, pages = User.objects.order_by('username'), managed_pages(request.user)
        if not request.user.is_superuser:
            users = users.filter(is_superuser=False, is_active=True).exclude(pk=request.user.pk)
        rights = rights_of([u.get_username() for u in users])
        return Response({'users': [user_json(u, {p: has for p, has in rights.get(u.get_username(), {}).items() if p in pages})
                                   for u in users], 'pages': pages})

    def post(self, request):
        user = User(username=clean_name(request.data.get('name')))
        try:
            user.clean_fields(exclude=['password'])
        except ValidationError:
            raise Refused('User name: use only letters, numbers and . _ - @ + with no space.')
        set_password(user, request.data.get('password'))
        try:
            with transaction.atomic():
                user.save()
        except IntegrityError:
            raise Refused('This user name is already there.')
        return Response(user_json(user), status=201)


class UserView(Base):
    """Give a new password, or turn a login on or off. Both end that person's open logins."""
    permission_classes = [IsAdmin]

    def patch(self, request, pk):
        user = get_object_or_404(User, pk=pk)
        if 'active' in request.data:
            active = request.data['active']
            if not isinstance(active, bool):
                raise Refused('Wrong data')
            if user == request.user and not active:
                raise Refused('You cannot turn off your own login.')
            user.is_active = active
        if 'password' in request.data:
            set_password(user, request.data['password'])
        user.save()
        if 'password' in request.data:
            cache.delete('login:' + user.get_username().encode().hex())
            if user == request.user:
                update_session_auth_hash(request, user)
        return Response(user_json(user))


class UserRightsView(Base):
    """Sets the rights of one user on the pages that are sent. Other pages stay as they are."""
    permission_classes = [ManagesUsers]

    def put(self, request, pk):
        given = request.data.get('rights')
        if not isinstance(given, dict) or not all(isinstance(has, list) and all(r in ALL for r in has) for has in given.values()):
            raise Refused('Wrong data')
        with transaction.atomic():
            # One at a time for each user, so that two admins cannot mix their changes
            user = get_object_or_404(User.objects.select_for_update(), pk=pk)
            name, main = user.get_username(), request.user.is_superuser
            if user.is_superuser:
                raise Refused('The main admin always has all rights.')
            if user == request.user:
                raise Refused('You cannot change your own rights.')
            mine, old = managed_pages(request.user), rights_of([name]).get(name, {})
            for page, has in given.items():
                has = complete(has)
                if page not in mine:
                    sheet = PAGES[page][2] if page in PAGES else page
                    raise Refused(f'You are not the admin of {sheet}. Nothing was saved.')
                if has == old.get(page, []):
                    continue
                tab, sub_tab, sheet = PAGES[page]
                if not main and 'admin' in [*has, *old.get(page, [])]:
                    raise Refused(f'Only the main admin can make or change an admin of {sheet}. Nothing was saved.')
                if not has:
                    UserRight.objects.filter(user=name, page=page).delete()
                    continue
                UserRight.objects.update_or_create(user=name, page=page, defaults={
                    'tab': tab, 'sub_tab': sub_tab, 'sheet': sheet, **{column: r in has for r, column in COLUMNS.items()},
                    'saved_by': request.user.get_username(), 'saved_on': timezone.now()})
        rights = rights_of([name]).get(name, {})
        return Response(user_json(user, {p: has for p, has in rights.items() if p in mine}))
