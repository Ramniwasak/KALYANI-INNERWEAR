"""What the API views share."""
import gzip
import hashlib
import logging
import re
import threading
from collections import defaultdict

from django.contrib.auth.password_validation import validate_password
from django.core.cache import caches
from django.core.exceptions import ValidationError
from django.db import InterfaceError, OperationalError, connection
from django.http import HttpResponse
from rest_framework.renderers import JSONRenderer
from rest_framework.response import Response
from rest_framework.views import APIView


log = logging.getLogger(__name__)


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
        if isinstance(error, (OperationalError, InterfaceError)):
            log.warning('The database did not answer: %s', error)
            return Response({'message': 'The database does not answer now. Nothing was saved. Try again in a moment.'}, status=503)
        return super().handle_exception(error)


KEEP = 2 * 60 * 60  # seconds
making = defaultdict(threading.Lock)  # one list is made once, however many people ask for it at the same moment


def sums(models):
    """MySQL itself adds up all that is in these tables, in a few ms. So a change made in Workbench shows too."""
    if connection.vendor != 'mysql':
        return None
    with connection.cursor() as cursor:
        cursor.execute('checksum table ' + ', '.join(f'`{m._meta.db_table}`' for m in models))
        return tuple(cursor.fetchall())


def unless_same(request, models, sees, make):
    """The answer of a long list, with a `tag` that stands for all of it. A screen that already has this list sends the tag
    as `have`, and then gets only the word `same`: a list is long, and most of the time nothing in it is new. The list itself
    is kept (server/fast.py) until one of its tables changes, so the next person gets it without the work of making it.

    `make` gives the data. It uses only the tables of `models`, and `sees`, which is what this person may see.
    """
    have, name = request.GET.get('have'), hashlib.sha256(repr(sees).encode()).hexdigest()[:32]

    def fresh():
        """The tag, and the list with the tag in it, packed (gzip)."""
        body = JSONRenderer().render(make())
        tag = hashlib.sha256(body).hexdigest()[:32]
        return tag, gzip.compress(body[:-1] + b',"tag":"' + tag.encode() + b'"}', 5, mtime=0)
    before = sums(models)  # before the reading: a change that comes meanwhile is then found by the next call
    if before is None:
        return answer(request, have, *fresh())
    state, lists = hashlib.sha256(repr(before).encode()).hexdigest()[:32], caches['lists']
    with making[name]:
        kept = lists.get(name + ':tag')
        tag = kept['tag'] if kept and kept['state'] == state else None
        data = None
        if tag and tag != have:  # the list is a second value, so it is looked at whether it is the one of this tag
            data = lists.get(name) or b''
            data = data[32:] if data[:32] == tag.encode() else None
        if not tag or tag != have and data is None:
            tag, data = fresh()
            lists.set(name, tag.encode() + data, KEEP)
            lists.set(name + ':tag', {'state': state, 'tag': tag}, KEEP)
    return answer(request, have, tag, data)


def answer(request, have, tag, data):
    if have == tag:
        return Response({'same': True, 'tag': tag}, headers={'X-Same': '1'})
    if 'gzip' not in request.headers.get('Accept-Encoding', ''):
        return HttpResponse(gzip.decompress(data), content_type='application/json')
    return HttpResponse(data, content_type='application/json', headers={'Content-Encoding': 'gzip', 'Vary': 'Accept-Encoding'})


def mobile(value):
    """The 10 digits of an Indian mobile number, however it was typed. Blank when it is not one."""
    digits = re.sub(r'[\s().+\-]', '', str(value or ''))
    found = re.fullmatch(r'(?:0|91|0091)?([6-9][0-9]{9})', digits)
    return found[1] if found else ''


def good_password(value, user=None):
    """The password, when it follows the rules in settings.py."""
    password = str(value or '')
    try:
        validate_password(password, user)
    except ValidationError as error:
        raise Refused(' '.join(error.messages))
    return password
