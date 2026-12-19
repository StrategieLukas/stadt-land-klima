# Directus localteam invitations

1. Set up a disposable `LokalteamMitglied` with membership in one localteam and create an unrelated localteam.
2. Log in to Directus Studio and verify that the member sees only the assigned team in the UI and API.
3. Confirm that regular members and unverified administrators cannot invite. As the verified designated administrator, open `/admin/content/editors/+` and verify that the invitation email, team selector and organisation fields are visible.
4. Attempt an invitation for the unrelated team and verify it is refused.
5. Invite an address to the assigned team. Verify that the resulting Directus user has the `LokalteamMitglied` role, invited status and one team membership. The editor record references that user, and the email shown in Studio resolves from the user account.
6. Verify that supplying a user reference or inviting an existing email address is refused.

In local email capture, look for **Willkommen bei Stadt.Land.Klima!** and the native Directus accept-invite link.
