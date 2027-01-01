"""Lets one web page from another address (WEB_ORIGIN) use this server: the screens on GitHub Pages.

Browsers do not keep our cookie for such a page. So it sends the login key in "Authorization: Login <key>" and gets
the key in "X-Login". Another site cannot do this: the browser itself writes the Origin, and only WEB_ORIGIN is
answered. That is also why these requests need no csrf token.
"""
from django.conf import settings
from django.http import HttpResponse, JsonResponse
from django.utils.cache import patch_vary_headers


class WebPage:
    """Must stand before SessionMiddleware, which then sees the key as if it was the cookie."""

    def __init__(self, get_response):
        self.get_response = get_response

    def __call__(self, request):
        origin = settings.WEB_ORIGIN
        if not origin or request.headers.get('Origin') != origin or not request.path.startswith('/api/'):
            return self.get_response(request)
        if request.method == 'OPTIONS':
            response = HttpResponse(status=204)
            response['Access-Control-Allow-Methods'] = 'GET, POST, PATCH, PUT, DELETE'
            response['Access-Control-Allow-Headers'] = 'authorization, content-type'
            response['Access-Control-Max-Age'] = '600'
        else:
            kind, _, key = request.headers.get('Authorization', '').partition(' ')
            request.COOKIES = {settings.SESSION_COOKIE_NAME: key} if kind == 'Login' and key else {}
            request._dont_enforce_csrf_checks = True
            response = self.get_response(request)
            made = response.cookies.get(settings.SESSION_COOKIE_NAME)
            if made and made.value:
                response['X-Login'] = made.value
            response.cookies.clear()
            response['Access-Control-Expose-Headers'] = 'X-Login'
        response['Access-Control-Allow-Origin'] = origin
        patch_vary_headers(response, ['Origin'])
        return response


class SafeAnswers:
    """Headers that every answer needs. The page itself has a stricter policy in frontend/vite.config.ts."""

    def __init__(self, get_response):
        self.get_response = get_response

    def __call__(self, request):
        response = self.get_response(request)
        if request.path.startswith('/api/'):
            response.setdefault('Cache-Control', 'no-store')  # no browser keeps the data on its disk
        response.setdefault('Content-Security-Policy', "frame-ancestors 'none'")  # no other site may show this one inside it
        response.setdefault('Permissions-Policy', 'camera=(self), microphone=(), geolocation=()')
        return response


SMALL = 64 * 1024
#: Certificates and PO copies come here. These calls check the login before they read anything.
BIG = ('/api/masters', '/api/orders', '/api/store', '/api/chat/documents')


class SmallRequests:
    """Refuses a big request where only a few words are expected, such as at the login, before it is read."""

    def __init__(self, get_response):
        self.get_response = get_response

    def __call__(self, request):
        try:
            size = int(request.META.get('CONTENT_LENGTH') or 0)
        except ValueError:
            size = 0
        if size > (settings.DATA_UPLOAD_MAX_MEMORY_SIZE if request.path.startswith(BIG) else SMALL):
            return JsonResponse({'message': 'This is too big for the server.'}, status=413)
        return self.get_response(request)
