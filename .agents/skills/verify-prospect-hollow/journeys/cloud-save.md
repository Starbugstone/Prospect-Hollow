# Cloud saves: account, second device, backup file and share link

**Prerequisites:** fresh runner stack and passing doctor. No outside account or mail
service. `start` points the API's mailer at port 2525 of the browser container, where
only this script listens. Each run registers a new `example.test` address, which never
leaves the stack.
**Command:** `bash scripts/verify-gameplay.sh run "$RUN" cloud-save`.
**Implementation:** `testing/browser/cloud-save.cjs`.

It plays the packaged game served by the backend image, with the real API and database.
Each device is a separate browser context. **After changing frontend source, use a
fresh `start`:** this page comes from the built image, not from Vite. WebGL is off, so
the map says that it needs 3D graphics; the script reads progress from Build and the API.

1. Phone, signed out: open `/play`; no API request is made. In Town & saves choose
   **Save online · Sign in**, enter the address and open the emailed link. Click
   **Sign in**, then **Back up**, name the town Juniper Bend and choose **Back it up**.
   Using the link again returns 401.
2. Phone: **Build for free** the well. The server's copy reaches a level 1 well under a
   higher revision, and the save status is **Saved**.
3. Laptop: sign in by pasting a second link under **Opened the email on another
   device?**, then **Open** the town. It has the well, also after a reload.
4. Phone: **My towns** → **More** → **Share & rename**. Save a backup file and turn on
   **Let other players visit**. A visitor without an account opens the link: the
   page names Juniper Bend and the API returns its level 1 well. The response holds neither the email address nor the private town ID.
   Turn sharing off: the visitor's reload says **This town is no longer shared.**
5. Tablet, signed out: Settings refuses an unrelated JSON file, then loads the backup
   with **Replace and continue**. The well survives a reload without any API request.
6. Phone: sign out in **Mayor’s Office** → **Devices**. A copy of the phone's
   cookie, which worked before, now gets 401; the laptop stays signed in.

Uncaught page errors and any API reply of 500 or above fail the check.

**Prove it can fail:** `PH_CLOUD_SAVE_DROP_UPLOADS=1 bash scripts/verify-gameplay.sh run
"$RUN2" cloud-save`, in another fresh run, drops the game's uploads. Step 2 must fail
waiting for the server to hold a level 1 well.

Evidence: `cloud-save.log`, `artifacts/cloud-save/` (`phone-saved.png`,
`laptop-reloaded.png`, `visitor.png`, `backup.json`, `result.json` with revisions and API
calls; `failure-N.png` per device after a failure).
Not covered: a real mail provider, changing the email address, deleting a town or
account, two devices with conflicting progress (`save-durability.cjs`, mocked network)
and MySQL. [Save history](cloud-restore.md) is a separate journey.
