# The Android app

The Kalyani software as an app for Android phones and tablets (Android 8 and newer).

**In short:** the app is a frame without screens of its own. At every opening it gets the screens from the server (the laptop with Start Kalyani, over the link of Manage users > Open for others). So a change of the software needs no new app.

| What changes | What a phone does |
| --- | --- |
| The screens or the server (`frontend/`, `backend/`) | Nothing to install. After the laptop took the new version, the app shows it at the next opening. If the app was only in the background, it asks "Open now?" |
| The app itself (this folder) | At the next opening the app gets the new file from the live page and updates itself. The first time Android asks for a permission. From Android 12 on it then needs no press, or only one the first time; older phones ask for a press on Update each time |

Link and login stay after an update. The app works only while the laptop, Start Kalyani and the link are on.

## Install it on a phone

1. Open https://ramniwasak.github.io/KALYANI-INNERWEAR/android/download/Kalyani.apk on the phone. Allow the browser to install, and press Install.
2. Open Kalyani, paste the link of the software, press Open. This is asked only once.
3. Log in as in the browser.

## What is where

| File | What it does |
| --- | --- |
| `download/Kalyani.apk`, `download/newest.json` | The finished app and its number. Phones look here. Made by `build.sh`, never by hand |
| `version.txt` | The number of the app. Raise it with every change in `src/` |
| `src/java/.../Main.java` | The screen: the page, the link, "does not answer", files, camera, print |
| `src/java/.../Update.java` | The app updates itself |
| `src/java/.../Bridge.java`, `src/assets/bridge.js` | Save, share, print, copy and open WhatsApp, which a page cannot do alone inside an app |
| `src/java/.../Files.java`, `Net.java` | Gives one file to another app; small requests |
| `build.sh` | Makes the app. It needs no Android Studio |
| `check.py` | Says if the finished app fits the code. GitHub runs it |
| `test/` | Uses the app on an emulator like a person. GitHub runs it for every change here (`.github/workflows/android.yml`) |

## Change the app

1. Change `src/`, raise `version.txt`.
2. `sh android/build.sh KEY_FOLDER`, then `python3 android/check.py`, and commit `download/` too.
3. After the merge every phone gets it at the next opening.

**The key.** Android takes an update only when it is signed with the same key as the app on the phone. The key (`kalyani.p12`, `password.txt`) is private and is NOT in this public repository. It is in the project files of the Claude project, folder `android-key`. Lost key: every phone must remove the app and install it again. Stolen key: somebody could make a false update, but would also need write access to this repository.

**Safety.** The app opens only https, only the server whose link was typed in, and gives every other address to the browser. Nobody gets in without a login. The link is not in the app and not in this repository.
