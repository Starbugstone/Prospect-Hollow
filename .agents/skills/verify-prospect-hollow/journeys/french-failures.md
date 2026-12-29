# French failures: what a French player reads when something fails

**Prerequisites:** those of [Cloud saves](cloud-save.md), including a fresh `start` after
a frontend change. No account or email: the sign-in replies are mocked in the page.
**Command:** `bash scripts/verify-gameplay.sh run "$RUN" french-failures`.
**Implementation:** `testing/browser/french-failures.cjs`.

Nine separate cases at 390 × 844, each in a new French browser context:

1. Sending a sign-in link without a connection, with the failure messages already loaded
   and with their download blocked (two cases).
2. The server refuses the link with 429. A message shown in English because its French
   text could not download turns French once the connection returns (two cases).
3. The background worker is blocked: the link is still sent. It stops during the request:
   the player reads that online saving is unavailable, and a second try works (two cases).
4. A device save from a newer version is announced and stays unchanged.
5. The town cannot open: the error card and **Réessayer** are French, also when the
   failure messages cannot download (two cases).

Uncaught page errors fail a case. The log prints `PASS` or `FAIL` for each one.

Evidence: `french-failures.log`, `artifacts/french-failures/` (one picture per case and
`results.json`). `testing/i18n.test.js` covers the retry rules and
`testing/server-messages-french.test.js` the text of every server message.
