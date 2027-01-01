"""Starts the server with all that works beside it: `python -m server.run`, in the folder backend/. On the laptop laptop/start.py
does the same with `begin` and `OPTIONS`."""
import os
import sys

#: One browser is one open line. Windows allows 512 in all. `trusted_proxy`: who may say where a call really came from
OPTIONS = {'threads': 8, 'trusted_proxy_headers': {'x-forwarded-proto', 'x-forwarded-for'}, 'max_request_body_size': 32 * 1024 * 1024, 'connection_limit': 450, 'ident': None}


def begin():
    from django.conf import settings

    from chat import cleanup
    from chat.live import bus
    from server import backup, fast, jobs, program
    if settings.LAPTOP and os.name == 'nt' and not settings.REDIS_URL:
        program.begin()
    fast.begin()
    bus.start()
    jobs.begin()
    cleanup.start()
    backup.begin()


def main():
    from django.core.management import call_command

    from server.wsgi import application
    call_command('make_tables')
    call_command('setup_admin')
    from django.conf import settings

    from chat.live import serve
    begin()
    port = int(os.environ.get('PORT', '8000'))
    print(f'Kalyani is running on port {port}', flush=True)
    serve(application, host='0.0.0.0', port=port, trusted_proxy=None if settings.LAPTOP else '*', **{k: v for k, v in OPTIONS.items() if not settings.LAPTOP or k != 'trusted_proxy_headers'}).run()


if __name__ == '__main__':
    sys.exit(main())
