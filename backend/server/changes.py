"""Tells the open screens which lists are old now, so that they read them again. Nobody has to ask every few seconds.

A list is named by the start of its address. No data goes along: a screen asks for the list as always, and the server looks at
the rights as always. So it does no harm to tell somebody who may not see that list.
"""
import threading
import time

#: Start of an address where something was saved -> the lists that can look different after it
STALE = (
    ('/api/vendor/orders', ('orders', 'store')),
    ('/api/vendor/prices', ('vendor-prices', 'orders')),
    ('/api/vendor-prices', ('vendor-prices', 'orders')),
    ('/api/orders', ('orders', 'store')),
    ('/api/store/', ('store', 'orders')),
    ('/api/masters', ('masters', 'orders', 'store', 'vendor-prices')),
    ('/api/users', ('users', 'me')),
)

GAP = 1  # seconds. Many saves one after the other, such as at scanning, are told together


class Told:
    """The first change is told at once, the next ones at the end of the gap."""

    def __init__(self):
        self.lock, self.lists, self.last, self.timer = threading.Lock(), set(), -GAP, None

    def tell(self, lists):
        with self.lock:
            self.lists.update(lists)
            if self.timer:
                return
            wait = self.last + GAP - time.monotonic()
            if wait > 0:
                self.timer = threading.Timer(wait, self.go)
                self.timer.daemon = True
                self.timer.start()
                return
        self.go()

    def go(self):
        from chat.live import hub
        with self.lock:
            lists, self.lists, self.timer, self.last = sorted(self.lists), set(), None, time.monotonic()
        if not lists:  # another save at the same moment has told them already
            return
        hub.stale(lists)
        if 'masters' in lists:  # the items whose prices the vendors type
            hub.stale(['vendor/prices'], 'v:')


told = Told()


class Changes:
    """Around every call. Stands after the save, which is in the database then."""

    def __init__(self, get_response):
        self.get_response = get_response

    def __call__(self, request):
        response = self.get_response(request)
        if request.method in ('POST', 'PUT', 'PATCH', 'DELETE') and response.status_code < 400:
            lists = next((lists for start, lists in STALE if request.path.startswith(start)), None)
            if lists:
                told.tell(lists)
        return response
