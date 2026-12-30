"""What the API views share."""
import re

from django.contrib.auth.password_validation import validate_password
from django.core.exceptions import ValidationError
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
