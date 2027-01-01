"""What the API views share."""
import hashlib
import re

from django.contrib.auth.password_validation import validate_password
from django.core.exceptions import ValidationError
from django.db import connection
from django.http import HttpResponse
from rest_framework.renderers import JSONRenderer
from rest_framework.response import Response
from rest_framework.views import APIView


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


#: What the tables held and what the person may see -> tag of that answer. Only tags are kept here, no data.
KNOWN = {}


def sums(models):
    """MySQL itself adds up all that is in these tables, in a few ms. So a change made in Workbench shows too."""
    if connection.vendor != 'mysql':
        return None
    with connection.cursor() as cursor:
        cursor.execute('checksum table ' + ', '.join(f'`{m._meta.db_table}`' for m in models))
        return tuple(cursor.fetchall())


def unless_same(request, models, sees, make):
    """The answer of a long list, with a `tag` that stands for all of it. A screen that already has this list sends the tag
    as `have`, and then gets only the word `same`: a list is long, and most of the time nothing in it is new.

    `make` gives the data. It uses only the tables of `models`, and `sees`, which is what this person may see.
    """
    have = request.GET.get('have')
    before = sums(models)  # before the reading: a change that comes meanwhile is then found by the next call
    key = before and (before, repr(sees))
    if have and key and KNOWN.get(key) == have:
        return Response({'same': True, 'tag': have}, headers={'X-Same': '1'})
    body = JSONRenderer().render(make())
    tag = hashlib.sha256(body).hexdigest()[:32]
    if key:
        if len(KNOWN) > 500:
            KNOWN.clear()
        KNOWN[key] = tag
    if have == tag:
        return Response({'same': True, 'tag': tag}, headers={'X-Same': '1'})
    return HttpResponse(body[:-1] + b',"tag":"' + tag.encode() + b'"}', content_type='application/json')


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
