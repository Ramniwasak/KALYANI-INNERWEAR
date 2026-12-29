# Kalyani Production

Production software for Kalyani. A web app for phones and computers.

**Working now:** login. Nobody can open the software without a user name and password. The admin adds people, gives new passwords and turns logins off on the Users page. Other screens come one by one.

The new software is in `web/`, `backend/` and `laptop/`. The old screens are in `frontend/` (see [its README](frontend/README.md)). GitHub Pages shows them from the files in the top folder: `index.html`, `assets/`, the icons, `manifest.webmanifest`, `sw.js` and `.nojekyll`. Do not move or delete those, or the live site stops.

This repository is public. Never put real business data, passwords, keys or a database address in it.

| Folder | What is in it |
| --- | --- |
| `web/` | Screens: React, TypeScript, Vite |
| `backend/` | Server: Django REST, PostgreSQL. It also hands out the built screens |
| `laptop/` | Makes a folder that runs on one Windows computer for testing, with nothing to install |
| `Dockerfile`, `render.yaml` | For the cloud server |

## Run on your own computer

Needs Python 3.12 or newer and Node 22 or newer.

    cd web && npm install && npm run build
    cd ../backend && pip install -r requirements.txt
    export DEBUG=1 ADMIN_USER=me ADMIN_PASSWORD='eight letters or more'
    python manage.py migrate && python manage.py createcachetable && python manage.py setup_admin
    python manage.py runserver

Open http://127.0.0.1:8000. Without `DATABASE_URL` the data is in a small SQLite file. While changing screens, run `npm run dev` in `web/` too and open the address it prints.

Checks: `python manage.py test` in `backend/`, and `npm run build` in `web/`.

## Test on a Windows laptop

`sh laptop/build.sh OUT` makes `Start Kalyani.bat` and `kalyani-app.zip` in the folder OUT. Copy both to the laptop and double-click the first. It carries its own Python. The data goes to the MySQL on that laptop, in a new database `kalyani_test`. The first start asks for the MySQL root password once, makes the database and a MySQL user for it, and does not keep the root password. The passwords it needs later stay in the folder `data` beside the start file, never in this repository. Only that laptop can open the software. After a change, build again with a higher number in `laptop/version.txt`.

To see the saved users, run this in MySQL Workbench: `select id, username, is_active, last_login from kalyani_test.auth_user;`

## Login rules

- Passwords are stored only as a hash. They need 8 letters or more and cannot be only numbers or a common password.
- 8 wrong tries on one user name stop that name for 15 minutes.
- A login ends 12 hours after the last use. A new password or turning a user off ends that person's open logins at once.
- Every new API view needs a login by default. Only `me` and `login` are open.
- `ADMIN_USER` and `ADMIN_PASSWORD` make the first user only. If the admin password is lost: `python manage.py changepassword NAME`, with `DATABASE_URL` set.

## Put it in the cloud

GitHub Pages cannot run the server. [Render](https://render.com) runs both the server and the database from `render.yaml`:

1. Open https://render.com/deploy?repo=https://github.com/Ramniwasak/KALYANI-INNERWEAR and log in.
2. Type `ADMIN_USER` and `ADMIN_PASSWORD` there only, and start it.

The free database stops 30 days after it is made, is deleted 14 days later, and has no backups. Move to a paid plan before real data goes in. To use another PostgreSQL, change `DATABASE_URL` in `render.yaml`.
