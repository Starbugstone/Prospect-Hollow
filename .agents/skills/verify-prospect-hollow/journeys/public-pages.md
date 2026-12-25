# Public pages: share-link visit, privacy notice and newer saves

**Prerequisites:** fresh runner stack and passing doctor. The API is mocked in the page.
**Command:** `bash scripts/verify-gameplay.sh run "$RUN" public-pages`.
**Implementation:** `testing/browser/public-pages.cjs`.

Eight separate cases, each in a new browser context:

1. `/visit#town=scene` opens Host Town without Web Locks, beside a device save from a
   newer version, and with local storage denied (three cases).
2. `/play` with a newer device save is read-only, says **This save needs a newer version
   of the game. Your saved copy is safe.** and leaves the stored text unchanged.
3. `/play` with a signed-in newer town keeps it when the cloud holds an older format,
   and requests no town download.
4. A first-time visitor joins the visit as Visitor.
5. `/privacy` and `/visit` offer **Reload the game** when their page chunk fails to load;
   the button then opens the page (two cases).

Uncaught page errors fail a case. The log prints `PASS` or `FAIL` for each one.

Evidence: `public-pages.log`; there are no screenshots. [Cloud saves](cloud-save.md)
opens a real shared town through the API. The privacy text itself is not checked.
