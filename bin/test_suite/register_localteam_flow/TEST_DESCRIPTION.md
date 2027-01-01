# Unified localteam registration

The [registration specification](../../../docs/LOCALTEAM_REGISTRATION.md) describes the two routes through the shared form.

## Found a localteam

1. Open `/register_localteam` and choose a municipality through the search. Use a disposable ARS and mock Stadt.Land.Zahl details.
2. Open **Lokalteam gründen** and enter first name, last name, email and optional international phone. Solve the challenges and submit.
3. Check the activation confirmation and the exact `LokalteamMitglied` role. Verify the registrar is the sole initial member and the designated admin.
4. Verify the draft team and municipality, selected ARS and preview token. Verify that the Directus preview link uses `FRONTEND_BASE_URL`.
5. Submit two founding requests concurrently for the same ARS. The winning request creates the only team, municipality and account.

## Join a localteam

1. Open the registration page with a disposable municipality that already has a linked team. Check the rating state and open **Lokalteam beitreten** with the keyboard on a narrow dark viewport.
2. Verify that focus moves to the shared form, the contact route is never opened, and the member-notification checkbox starts checked with the sharing disclosure.
3. Submit one registration with the checkbox selected and one with it cleared. Verify exact `LokalteamMitglied` role, invited status, names, one team junction and a reference-only editor record each time.
4. Verify the central notification in both cases and the member notification only with consent. With `TEST_MAILPIT_URL` configured, inspect the subject, recipients, first name and email and check the native invitation link.

## Boundary and recovery cases

- Invalid inputs, CAPTCHA failure, rate limiting, stale join or founding actions, existing accounts and non-administrator Directus callers are refused.
- A failed team lookup on a `mode=join` link offers a retry without enabling founding or opening a form. A successful retry for an existing team opens the join form directly. A stale slug cannot change the team selected by the ARS.
- An unpublished rating with progress and a published rating below 100% both display the in-progress state. Preview and publication authorization are exercised separately in `municipalityPublishingFlow.ts`.
