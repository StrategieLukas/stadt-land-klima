# Directus localteam invitations

1. Set up a disposable local team with two accounts sharing the `LokalteamMitglied` role, one designated administrator and one regular member. Create an unrelated team and verify Studio and API visibility.
2. Check that the designated team administrator needs verification to invite. An ordinary verified member cannot invite.
3. As the verified administrator, open `/admin/content/editors/+` and verify the invitation email, team selector and organisation fields.
4. Refuse cross-team invitations, supplied user references and duplicate emails. A valid invitation creates an invited `LokalteamMitglied` with one team membership and a linked editor record.
5. Check that the sender's eleventh invitation in seven days is refused before account creation.
6. Verify that pending contacts stay hidden. Activate the account and verify that Studio displays the name and email only after the viewer is verified.
7. Check the same-team roster, including active unverified teammates and the team administrator. Verify revocation, suspension, profile grants and removal of the last editor assignment.
8. Delete the designated administrator and verify that the successor keeps their existing role and verification status.

In local email capture, look for **Willkommen bei Stadt.Land.Klima!** and the native Directus accept-invite link.
