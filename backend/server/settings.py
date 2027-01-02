"""Settings come from environment variables, so no password is ever in the repository."""
import os
from pathlib import Path

import dj_database_url

BASE_DIR = Path(__file__).resolve().parent.parent
WEB = BASE_DIR.parent / 'frontend' / 'dist'  # made by `npm run build:server` in frontend/
DEBUG = os.environ.get('DEBUG') == '1'
# The Gmail that sends the mails, see accounts/mail.py. Outside backend/, because that folder goes into the update.
MAIL_FILE = Path(os.environ['KALYANI_DATA']) / 'mail.json' if 'KALYANI_DATA' in os.environ else BASE_DIR.parent / 'mail.local'
# Where the program for the link for other devices is kept, see accounts/outside.py
OUTSIDE_FOLDER = MAIL_FILE.parent / 'link'
VENDOR_FILES = MAIL_FILE.parent / 'vendor-files' if 'KALYANI_DATA' in os.environ else BASE_DIR.parent / 'vendor-files.local'
# The chats, see chat/files.py and chat/lifecycle.py
DOCUMENT_FILES = MAIL_FILE.parent / 'documents' if 'KALYANI_DATA' in os.environ else BASE_DIR.parent / 'documents.local'
CHAT_SETTINGS = MAIL_FILE.parent / 'chat.json' if 'KALYANI_DATA' in os.environ else BASE_DIR.parent / 'chat.local'
EMAIL_BACKEND = 'accounts.mail.Gmail'
SECRET_KEY = os.environ.get('SECRET_KEY') or ('only-for-my-own-computer' if DEBUG else '')
# The https page that may use this server from another address (the screens on GitHub Pages). Empty: none.
WEB_ORIGIN = os.environ.get('WEB_ORIGIN', '')
APP_VERSION = os.environ.get('APP_VERSION', '')
LAPTOP = os.environ.get('LAPTOP') == '1'  # test on one computer, see laptop/: plain http, no hosting
if not SECRET_KEY:
    raise RuntimeError('Set SECRET_KEY (or DEBUG=1 on your own computer).')

HOST = os.environ.get('RENDER_EXTERNAL_HOSTNAME')
ALLOWED_HOSTS = [HOST] if HOST else ['localhost', '127.0.0.1']
CSRF_TRUSTED_ORIGINS = [f'https://{HOST}'] if HOST else []

INSTALLED_APPS = [
    'django.contrib.auth',
    'django.contrib.contenttypes',
    'django.contrib.sessions',
    'rest_framework',
    'accounts',
    'masters',
    'purchase',
    'store',
    'chat',
]
MIDDLEWARE = [
    'accounts.views.Health',
    'accounts.outside.OnlySafe',
    'accounts.web.SafeAnswers',
    'django.middleware.security.SecurityMiddleware',
    'whitenoise.middleware.WhiteNoiseMiddleware',
    'django.middleware.gzip.GZipMiddleware',  # after WhiteNoise: the files in assets/ are packed already
    'chat.report.Count',
    'accounts.web.WebPage',
    'accounts.web.SmallRequests',
    'server.changes.Changes',
    'django.contrib.sessions.middleware.SessionMiddleware',
    'django.middleware.common.CommonMiddleware',
    'django.middleware.csrf.CsrfViewMiddleware',
    'django.contrib.auth.middleware.AuthenticationMiddleware',
    'django.middleware.clickjacking.XFrameOptionsMiddleware',
]
ROOT_URLCONF = 'server.urls'
TEMPLATES = [{'BACKEND': 'django.template.backends.django.DjangoTemplates'}]

if os.environ.get('DATABASE_URL', '').startswith('mysql'):  # PyMySQL stands in for mysqlclient, whose version Django asks for
    import pymysql
    pymysql.version_info = (2, 2, 1, 'final', 0)
    pymysql.install_as_MySQLdb()

# A connection stays open for the next calls, because logging in to the database takes longer than most questions to it.
# It is looked at before each call, so a restart of MySQL or a laptop that slept does no harm.
DATABASES = {'default': dj_database_url.config(default=f'sqlite:///{BASE_DIR / "data.sqlite3"}', conn_max_age=600, conn_health_checks=True)}
# Dates are stored in Indian time where the database keeps no time zone, so they read right in MySQL Workbench
if DATABASES['default']['ENGINE'].endswith('mysql'):
    DATABASES['default']['TIME_ZONE'] = 'Asia/Kolkata'
DATA_UPLOAD_MAX_MEMORY_SIZE = 40 * 1024 * 1024  # the 5 documents of a vendor, 5 MB each, or the copy of a PO come in one piece. See also SmallRequests in accounts/web.py
# Redis, when there is one (server/fast.py). On the laptop server/program.py starts it. Nothing that must stay is in there
REDIS_URL = os.environ.get('REDIS_URL', '')
# Open logins, counted wrong tries and lists that were read already are in Redis and in the memory of this server, so MySQL
# holds only our own tables. The logins have a place of their own, so a flood of wrong tries cannot push them out.
CACHES = {name: {'BACKEND': 'server.fast.Cache', 'LOCATION': name, 'OPTIONS': {'MAX_ENTRIES': most}}
          for name, most in (('default', 10000), ('sessions', 10000), ('lists', 40))}
SESSION_CACHE_ALIAS = 'sessions'
SESSION_ENGINE = 'django.contrib.sessions.backends.cache'
AUTH_USER_MODEL = 'accounts.User'
AUTHENTICATION_BACKENDS = ['accounts.models.Backend']
SILENCED_SYSTEM_CHECKS = ['fields.W342']
DEFAULT_AUTO_FIELD = 'django.db.models.BigAutoField'
AUTH_PASSWORD_VALIDATORS = [
    {'NAME': 'django.contrib.auth.password_validation.MinimumLengthValidator', 'OPTIONS': {'min_length': 8}},
    {'NAME': 'django.contrib.auth.password_validation.CommonPasswordValidator'},
    {'NAME': 'django.contrib.auth.password_validation.NumericPasswordValidator'},
]
# Login ends 12 hours after the person last used the software
SESSION_COOKIE_AGE = 12 * 60 * 60
SESSION_SAVE_EVERY_REQUEST = True
WHITENOISE_ROOT = WEB if WEB.exists() else None
# The names in assets/ change with their content, so a browser may keep them. That also saves the limit of the outside link.
WHITENOISE_IMMUTABLE_FILE_TEST = r'^/assets/'
TIME_ZONE = 'Asia/Kolkata'
USE_TZ = True

if not (DEBUG or LAPTOP):
    SECURE_PROXY_SSL_HEADER = ('HTTP_X_FORWARDED_PROTO', 'https')
    SECURE_SSL_REDIRECT = True
    SESSION_COOKIE_SECURE = True
    CSRF_COOKIE_SECURE = True

REST_FRAMEWORK = {
    'DEFAULT_AUTHENTICATION_CLASSES': ['rest_framework.authentication.SessionAuthentication'],
    'DEFAULT_PERMISSION_CLASSES': ['rest_framework.permissions.IsAuthenticated'],
    'DEFAULT_RENDERER_CLASSES': ['rest_framework.renderers.JSONRenderer'],
    'DEFAULT_PARSER_CLASSES': ['rest_framework.parsers.JSONParser'],
}
