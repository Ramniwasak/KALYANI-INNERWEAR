"""Login, logout and the list of people who may log in.

Every new API view needs a login by itself (see REST_FRAMEWORK in settings.py).
Only MeView, LoginView and the OTP views are open, because they are used before the login. Vendors: see vendors.py.
"""
from django.conf import settings
from django.contrib.auth import authenticate, get_user_model, login, logout, update_session_auth_hash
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

from chat.live import hub

from .base import Base, Refused, good_password, mobile
from .models import UserRight
from .rights import ALL, COLUMNS, PAGES, complete, my_rights, rights_of
from .vendors import Guess, check_vendor, send_otp, tries_key, vendor_json, vendor_of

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
        inside = request.META.get('HTTP_HOST', '').partition(':')[0] in ('localhost', '127.0.0.1')  # Start Kalyani asks for the version
        return JsonResponse({'ok': True, **({'version': settings.APP_VERSION} if inside else {})})


def page(request):
    """The empty shell of the screens. It holds no data; data comes only from the API after login."""
    if not settings.WEB.exists():
        return HttpResponse('Run `npm run build:server` in frontend/ first.', status=503)
    response = HttpResponse((settings.WEB / 'index.html').read_bytes())
    response['Cache-Control'] = 'no-cache'
    return response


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
        if request.user.is_authenticated:
            return Response(me_json(request.user))
        found = vendor_of(request)
        return Response(vendor_json(*found) if found else {'user': None, 'admin': False, 'rights': {}})


@method_decorator(csrf_protect, name='dispatch')
class LoginView(Base):
    """One login for all. A user is in after this. A vendor types the mobile number, and then still needs the OTP."""
    permission_classes = [AllowAny]

    def post(self, request):
        name, password = clean_name(request.data.get('user'))[:150], str(request.data.get('password') or '')
        # MySQL finds "ram" for "rám" too. Every way of writing one name must count as the same name, or the limit of wrong tries is none
        found = User.objects.filter(username=name).values_list('username', flat=True).first()
        name, phone = found or name, '' if found else mobile(name)
        guess = Guess(request, tries_key(phone or name))
        # Both checks also refuse somebody who is turned off or not there, with the same answer
        who = check_vendor(phone, password) if phone else authenticate(request, username=name, password=password)
        if not who:
            raise Refused('User name or password is wrong.')
        guess.right()
        if phone:
            return Response(send_otp(*who))
        request.session.pop('vendor', None)
        login(request, who)
        return Response(me_json(who))


class LoggedIn(BasePermission):
    """A user or a vendor."""

    def has_permission(self, request, view):
        return bool(request.user and request.user.is_authenticated) or vendor_of(request) is not None


@method_decorator(csrf_protect, name='dispatch')
class LogoutView(Base):
    permission_classes = [LoggedIn]

    def post(self, request):
        hub.end_session(request.session.session_key)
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
        if mobile(user.username):
            raise Refused('A mobile number is the user name of a vendor. Choose another user name.')
        user.set_password(good_password(request.data.get('password'), user))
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
            user.set_password(good_password(request.data['password'], user))
        user.save()
        if 'password' in request.data:
            cache.delete(tries_key(user.get_username()))
            if user == request.user:
                update_session_auth_hash(request, user)
        if 'password' in request.data or not user.is_active:
            hub.end(f'u:{user.get_username()}', but=request.session.session_key if user == request.user else None)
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
        hub.forget(f'u:{name}')
        rights = rights_of([name]).get(name, {})
        return Response(user_json(user, {p: has for p, has in rights.items() if p in mine}))
