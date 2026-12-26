import { assertLocalGroups } from "./localGroups.js";
import { deepStrictEqual, rejects } from "node:assert/strict";
import { randomUUID } from "node:crypto";
import type { Browser } from "playwright";
import { assert, assertEqual, assertIncludes, assertNotIncludes } from "../lib/assert.js";
import { gotoDirectusContent, loginDirectus, newContext, visibleText } from "../lib/browser.js";
import type { DirectusClient } from "../lib/directus.js";
import type { TestFixture } from "../lib/fixture.js";
import type { TestRunner } from "../lib/runner.js";
import { waitFor } from "../lib/wait.js";

interface DirectusUser {
  id: string;
  email: string;
  status: string;
  role: string | { id: string; name?: string };
}

interface Editor {
  id: string;
  user_id: string | { id: string; email: string } | null;
  organisation?: string | null;
  localteam_id: string | { id: string; name?: string };
}

interface LocalteamUserJunction {
  id: string;
  directus_users_id: string;
  localteam_id: string;
}

function roleName(user: DirectusUser): string | undefined {
  return typeof user.role === "object" ? user.role.name : undefined;
}

function relationId(value: string | { id: string } | null | undefined): string | null {
  if (!value) return null;
  return typeof value === "object" ? value.id : value;
}

async function readInvitedUser(admin: DirectusClient, email: string): Promise<DirectusUser | undefined> {
  const users = await admin.readUsers<DirectusUser>({
    filter: { email: { _eq: email } },
    fields: ["id", "email", "status", "role.name"],
    limit: 1,
  });
  return users[0];
}

export async function runAddUserFlow(runner: TestRunner, fixture: TestFixture, browser: Browser): Promise<void> {
  let hiddenLocalteamId: string | null = null;
  const hiddenMunicipalityName = `Hidden Municipality ${fixture.config.runId}`;

  await runner.step("Local groups: create a draft, add and replace an approved logo", () =>
    assertLocalGroups(fixture.admin),
  );

  await runner.step("Add user: backend app shows only the permitted localteam", async () => {
    const hiddenLocalteam = await fixture.admin.createItem<{ id: string }>("localteams", {
      name: `AutomatedHidden ${fixture.config.runId}`,
      municipality_name: hiddenMunicipalityName,
      slug: `automated-hidden-${fixture.config.runId}`,
      status: "published",
    });
    hiddenLocalteamId = hiddenLocalteam.id;

    const context = await newContext(browser);
    const page = await context.newPage();
    try {
      await loginDirectus(
        page,
        fixture.config.backendUrl,
        fixture.localteamMember.email,
        fixture.localteamMember.password,
      );
      await gotoDirectusContent(page, fixture.config.backendUrl, "localteams");
      await page.getByText(fixture.municipalityName).waitFor({ state: "visible", timeout: 20_000 });
      const text = await visibleText(page);
      assertNotIncludes(
        text,
        fixture.localteamAdmin.email,
        "An unverified viewer cannot read the team administrator’s email",
      );
      assertIncludes(text, fixture.municipalityName, "LokalteamMitglied must see their assigned localteam in Directus");
      assertNotIncludes(
        text,
        hiddenMunicipalityName,
        "LokalteamMitglied must not see unassigned localteams in Directus",
      );

      const visibleLocalteams = await fixture.localteamMember.client.readItems<{ id: string; name: string }>(
        "localteams",
        {
          fields: ["id", "name"],
          limit: -1,
        },
      );
      assertEqual(visibleLocalteams.length, 1, "User API visibility must be restricted to one localteam");
      assertEqual(visibleLocalteams[0]?.id, fixture.localteam.id, "Visible localteam must be the assigned one");
    } finally {
      await context.close();
    }
  });

  await runner.step("Add user: optional membership rejects duplicate, second-team and nested assignments", async () => {
    assert(hiddenLocalteamId, "Hidden localteam setup did not run");
    const links = "junction_directus_users_localteams";
    const member = fixture.localteamMember.id;
    const assignments = (id: string) =>
      fixture.admin.readItems<LocalteamUserJunction>(links, {
        filter: { directus_users_id: { _eq: id } },
        fields: ["id", "directus_users_id", "localteam_id", "receive_mail"],
        limit: -1,
      });
    const before = await assignments(member);
    assertEqual(before.length, 1, "The existing membership must be unique");
    assertEqual((await assignments(fixture.wahlcheckAdmin.id)).length, 0, "Other roles need no localteam");
    for (const team of [fixture.localteam.id, hiddenLocalteamId]) {
      await rejects(
        fixture.admin.createItem(links, { directus_users_id: member, localteam_id: team }),
        /failed with (400|409)/,
      );
    }
    await rejects(
      fixture.admin.updateUser(member, {
        localteams: { create: [{ localteam_id: hiddenLocalteamId }] },
      }),
      /failed with (400|409)/,
    );
    await rejects(fixture.admin.updateItem("localteams", hiddenLocalteamId, { admin_id: member }), /failed with 400/);
    const hidden = await fixture.admin.readItem<{ admin_id: string | null }>("localteams", hiddenLocalteamId, [
      "admin_id",
    ]);
    assertEqual(hidden.admin_id, null, "A member cannot administer another team");
    deepStrictEqual(await assignments(member), before);
  });

  await runner.step("Add user: unlinking or deleting either side removes the membership row", async () => {
    const { admin, config } = fixture;
    const links = "junction_directus_users_localteams";
    const team = await admin.createItem<{ id: string }>("localteams", {
      name: `Automated unlink ${config.runId}`,
      municipality_name: `Unlink ${config.runId}`,
      slug: `automated-unlink-${config.runId}`,
      status: "draft",
    });
    const person = await fixture.createMemberForTeam(team.id, "unlink");
    const find = (filter: Record<string, unknown>) =>
      admin.readItems<{ id: number }>(links, { filter, fields: ["id"] });
    const membership = async () => {
      const [link] = await find({ directus_users_id: { _eq: person.id } });
      assert(link, "Expected a linked account");
      return link.id;
    };
    const gone = async (id: number) =>
      assertEqual((await find({ id: { _eq: id } })).length, 0, "Remove the junction row");
    const first = await membership();
    await admin.updateUser(person.id, { localteams: { delete: [first] } });
    await gone(first);
    await admin.updateUser(person.id, { localteams: { create: [{ localteam_id: team.id }] } });
    const second = await membership();
    await admin.deleteUser(person.id);
    await gone(second);
    const third = await admin.createItem<{ id: number }>(links, {
      directus_users_id: fixture.wahlcheckAdmin.id,
      localteam_id: team.id,
    });
    await admin.deleteItem("localteams", team.id);
    await gone(third.id);
  });

  await runner.step("Add user: only the verified designated team admin can invite", async () => {
    const { localteamAdmin: owner, localteamMember: member, admin } = fixture;
    const invite = (client: DirectusClient) =>
      client.createItem("editors", {
        invite_email: fixture.invitedEmail,
        localteam_id: fixture.localteam.id,
      });
    await admin.updateUser(owner.id, { verified: false });
    await rejects(invite(owner.client), /403/);
    await rejects(owner.client.updateUser(owner.id, { verified: true }), /403/);
    await admin.updateUser(member.id, { verified: true });
    await rejects(invite(member.client), /403/);
    await admin.updateUser(member.id, { verified: false });
    await rejects(invite(member.client), /403/);
    await rejects(invite(admin), /403/);
    assertEqual(await readInvitedUser(admin, fixture.invitedEmail), undefined, "Denials must precede provisioning");
    await admin.updateUser(owner.id, { verified: true });
  });

  await runner.step("Add user: editor create screen exposes the required visible fields", async () => {
    const context = await newContext(browser);
    const page = await context.newPage();
    try {
      await loginDirectus(
        page,
        fixture.config.backendUrl,
        fixture.localteamAdmin.email,
        fixture.localteamAdmin.password,
      );
      const text = await gotoDirectusContent(page, fixture.config.backendUrl, "editors", "+");
      assertIncludes(text, "Erstelle Teammitglied", "Editor create page must render in Directus");
      assertIncludes(text, "E-Mail-Adresse für die Einladung", "Editor create page must expose the email field");
      assertIncludes(text, "Lokalteam", "Editor create page must expose the localteam field");
      assertIncludes(text, "Organisation", "Editor create page must expose the organisation field");
      assertIncludes(text, "Element auswählen", "Localteam field must be selectable in the Directus app");
    } finally {
      await context.close();
    }
  });

  await runner.step("Add user: verified administrator cannot invite users to another localteam", async () => {
    assert(hiddenLocalteamId, "Hidden localteam setup did not run");

    let createError: unknown;
    try {
      await fixture.localteamAdmin.client.createItem<Editor>("editors", {
        invite_email: `forbidden-invite-${fixture.config.runId}@stadt-land-klima.de`,
        localteam_id: hiddenLocalteamId,
        organisation: `Forbidden Organisation ${fixture.config.runId}`,
      });
    } catch (error) {
      createError = error;
    }

    assert(createError, "A verified administrator must not invite users to an unrelated localteam");
    assertIncludes(String(createError), "403", "Cross-localteam invitation must return HTTP 403");
  });

  await runner.step(
    "Add user: creating an editor triggers invited user creation and localteam assignment",
    async () => {
      assert(hiddenLocalteamId, "Hidden localteam setup did not run");

      const editor = await fixture.localteamAdmin.client.createItem<Editor>("editors", {
        invite_email: fixture.invitedEmail,
        localteam_id: fixture.localteam.id,
        organisation: `Automated Organisation ${fixture.config.runId}`,
      });
      assertEqual(
        relationId(editor.localteam_id),
        fixture.localteam.id,
        "Created editor must target the assigned localteam",
      );

      const invitedUser = await waitFor(
        "invited Directus user created by editor flow",
        async () => {
          const user = await readInvitedUser(fixture.admin, fixture.invitedEmail);
          return user ?? false;
        },
        { timeoutMs: 30_000 },
      );

      assertEqual(relationId(editor.user_id), invitedUser.id, "Editor references the invited account");
      assert(!("email" in editor), "Editor has no duplicate email field");
      assertEqual(invitedUser.status, "invited", "Editor flow must create an invited Directus user");
      assertEqual(roleName(invitedUser), "LokalteamMitglied", "Editor flow must assign LokalteamMitglied role");

      const junctions = await fixture.admin.readItems<LocalteamUserJunction>("junction_directus_users_localteams", {
        filter: {
          directus_users_id: { _eq: invitedUser.id },
          localteam_id: { _eq: fixture.localteam.id },
        },
        fields: ["id", "directus_users_id", "localteam_id"],
        limit: -1,
      });
      assertEqual(junctions.length, 1, "Invited user must be linked to the invited localteam exactly once");

      const visibleEditors = await fixture.localteamAdmin.client.readItems<Editor>("editors", {
        filter: { user_id: { _eq: invitedUser.id } },
        fields: ["id", "user_id.email", "localteam_id"],
        limit: 1,
      });
      assertEqual(visibleEditors.length, 1, "Inviting user must see the new editor record");
      assertEqual(visibleEditors[0]?.user_id, null, "Pending accounts must not expose roster contacts");
      await rejects(
        fixture.localteamAdmin.client.createItem("editors", {
          invite_email: fixture.invitedEmail,
          localteam_id: fixture.localteam.id,
          user_id: fixture.localteamAdmin.id,
        }),
        /400/,
      );
      await rejects(
        fixture.localteamAdmin.client.createItem("editors", {
          invite_email: fixture.invitedEmail,
          localteam_id: fixture.localteam.id,
        }),
        /409/,
      );
    },
  );

  await runner.step("Add user: team administrators can send ten invitations per rolling week", async () => {
    const { admin, localteamAdmin: owner } = fixture;
    const subject = "role-invitation:" + owner.id;
    const requests = await admin.readItems("role_invitation_requests", {
      filter: { subject: { _eq: subject } },
      fields: ["id"],
    });
    assertEqual(requests.length, 1, "Only the authorized invitation should have used a slot");
    // Simulate nine earlier invitations without sending test email.
    await admin.request("POST", "/items/role_invitation_requests", {
      body: Array.from({ length: 9 }, () => ({
        id: randomUUID(),
        subject,
        created_at: new Date(Date.now() - 2 * 86400_000).toISOString(),
      })),
    });
    const email = `automated-limited-${fixture.config.runId}@stadt-land-klima.de`;
    await rejects(
      owner.client.createItem("editors", { invite_email: email, localteam_id: fixture.localteam.id }),
      /429/,
    );
    assertEqual(await readInvitedUser(admin, email), undefined, "Exhaustion must precede provisioning");
  });

  await runner.step("Add user: editor record is visible in the Directus app", async () => {
    const context = await newContext(browser);
    const page = await context.newPage();
    try {
      await loginDirectus(
        page,
        fixture.config.backendUrl,
        fixture.localteamMember.email,
        fixture.localteamMember.password,
      );
      await gotoDirectusContent(page, fixture.config.backendUrl, "editors");
      const pendingText = await visibleText(page);
      assertNotIncludes(pendingText, fixture.invitedEmail, "A pending invitation must not expose contact details");
      const invited = await readInvitedUser(fixture.admin, fixture.invitedEmail);
      assert(invited, "Missing invited user");
      await fixture.admin.updateUser(invited.id, { status: "active", first_name: "Team", last_name: "Kontakt" });
      await gotoDirectusContent(page, fixture.config.backendUrl, "editors");
      assertNotIncludes(
        await visibleText(page),
        fixture.invitedEmail,
        "An unverified viewer cannot read the active contact",
      );
      await fixture.admin.updateUser(fixture.localteamMember.id, { verified: true });
      await page.reload();
      await page
        .getByText(fixture.invitedEmail, { exact: false })
        .first()
        .waitFor({ state: "visible", timeout: 20_000 });
      const text = await visibleText(page);
      assertIncludes(text, "Team Kontakt", "The team list must resolve the active member's name");
      assertIncludes(text, fixture.invitedEmail, "A verified viewer can read the active contact");
      assertNotIncludes(text, hiddenMunicipalityName, "Editors list must not expose unrelated localteams");

      const teams = await gotoDirectusContent(page, fixture.config.backendUrl, "localteams");
      assertIncludes(teams, fixture.localteamAdmin.email, "A verified viewer can read the team administrator’s email");
      assertIncludes(
        teams,
        `Automated ${fixture.localteamAdmin.roleName}`,
        "The administrator’s name is visible in the team list",
      );
      await gotoDirectusContent(page, fixture.config.backendUrl, "localteams", fixture.localteam.id);
      const roster = page.getByTestId("localteam-roster");
      await roster.getByText(fixture.invitedEmail, { exact: true }).waitFor();
      const contacts = await roster.innerText();
      assertIncludes(contacts, fixture.localteamAdmin.email, "The roster includes its administrator");
      assertIncludes(contacts, "Team Kontakt", "Show the linked account details");
      assertIncludes(contacts, "Nicht verifiziert", "Show unverified active teammates");
    } finally {
      await context.close();
      await fixture.admin.updateUser(fixture.localteamMember.id, { verified: false });
    }
  });

  await runner.step("Add user: deleting the last editor assignment preserves the account", async () => {
    const user = await readInvitedUser(fixture.admin, fixture.invitedEmail);
    assert(user, "Missing invited user");
    const [editor] = await fixture.admin.readItems<Editor>("editors", {
      filter: { user_id: { _eq: user.id }, localteam_id: { _eq: fixture.localteam.id } },
      fields: ["id"],
    });
    assert(editor, "Missing editor assignment");
    await rejects(fixture.localteamMember.client.deleteItem("editors", editor.id), /403/);
    await fixture.admin.deleteItem("editors", editor.id);
    const memberships = await fixture.admin.readItems<LocalteamUserJunction>("junction_directus_users_localteams", {
      filter: { directus_users_id: { _eq: user.id } },
      fields: ["id"],
    });
    assertEqual(memberships.length, 0, "Editor deletion removes the team membership");
    assertEqual((await readInvitedUser(fixture.admin, fixture.invitedEmail))?.id, user.id, "Account survives");
  });

  await runner.step("Add user: only verified viewers see active teammates and team administrators", async () => {
    assert(hiddenLocalteamId, "Hidden localteam setup did not run");
    const { localteamAdmin: owner, localteamMember: member, admin } = fixture;
    const outsider = await fixture.createMemberForTeam(hiddenLocalteamId, "outside");
    await admin.updateUser(outsider.id, { verified: true });
    const roster = (viewer: DirectusClient, team = fixture.localteam.id) =>
      viewer.request<{ id: string; leader: boolean; verified: boolean; status: string; email: string }[]>(
        "GET",
        `/localteam-roster-api/${team}`,
      );
    await rejects(roster(member.client), /403/);
    await rejects(roster(owner.client, hiddenLocalteamId), /403/);
    const rows = await roster(owner.client);
    assertEqual(rows[0]?.id, owner.id, "The leader appears first");
    assertEqual(rows[0]?.leader, true, "Label the current administrator");
    assertEqual(
      rows.find((row) => row.id === member.id)?.verified,
      false,
      "Show verification without filtering out active members",
    );
    assert(
      rows.every((row) => row.status === "active" && row.id !== outsider.id),
      "Only active teammates are visible",
    );
    deepStrictEqual(Object.keys(rows[0]!).sort(), [
      "email",
      "first_name",
      "id",
      "last_name",
      "leader",
      "status",
      "verified",
    ]);
    const contact = async (viewer: DirectusClient, id: string) => {
      const [user] = await viewer.readUsers({
        fields: ["id", "first_name", "last_name", "email"],
        filter: { id: { _eq: id } },
      });
      return user;
    };
    assertEqual(
      await contact(member.client, owner.id),
      undefined,
      "A different verified teammate cannot qualify the viewer",
    );
    deepStrictEqual(
      await contact(owner.client, member.id),
      { id: member.id, first_name: "Automated", last_name: member.roleName, email: member.email },
      "The teammate need not be verified",
    );
    await admin.updateUser(member.id, { verified: true });
    try {
      assert(
        (await roster(member.client)).some((row) => row.email === owner.email),
        "Verification enables the roster",
      );
      deepStrictEqual(await contact(member.client, owner.id), {
        id: owner.id,
        first_name: "Automated",
        last_name: owner.roleName,
        email: owner.email,
      });
      assertEqual(
        await contact(member.client, outsider.id),
        undefined,
        "Verified viewers still cannot see another team",
      );
      assertEqual(await contact(outsider.client, owner.id), undefined, "Other teams cannot see the administrator");
      await admin.updateUser(member.id, { verified: false });
      assertEqual(await contact(member.client, owner.id), undefined, "Revocation must take effect in the same session");
      await rejects(roster(member.client), /403/);
    } finally {
      await admin.updateUser(member.id, { verified: false });
    }
  });

  await runner.step("Add user: profile grants scope roster emails and invitations to one team", async () => {
    assert(hiddenLocalteamId, "Hidden localteam setup did not run");
    const member = fixture.localteamMember;
    const editor = await fixture.createMemberForTeam(fixture.localteam.id, "profile", "ErfolgsprojekteRedaktion");
    const email = `automated-profile-invite-${fixture.config.runId}@stadt-land-klima.de`;
    const invite = (team: string, fields = {}) =>
      editor.client.createItem<Editor>("editors", {
        invite_email: email,
        localteam_id: team,
        ...fields,
      });
    const visibleEmail = async (viewer: DirectusClient, id: string) => {
      const [user] = await viewer.readUsers<{ email?: string }>({
        fields: ["id", "email"],
        filter: { id: { _eq: id } },
      });
      return user?.email ?? null;
    };
    const [policy] = await fixture.admin.request<{ id: string }[]>("GET", "/policies", {
      query: { fields: "id", filter: JSON.stringify({ name: { _eq: "Lokalteam-Mitglied" } }) },
    });
    assert(policy, "Local policy must exist");
    await rejects(editor.client.updateUser(editor.id, { policies: { create: [{ policy: policy.id }] } }), /403/);
    await rejects(invite(fixture.localteam.id), /403/);
    const owner = fixture.localteamAdmin;
    assertEqual(
      await visibleEmail(owner.client, editor.id),
      editor.email,
      "Every active teammate is visible to a verified member",
    );
    assertEqual(await visibleEmail(member.client, editor.id), null, "Unverified viewers cannot see teammates");
    assertEqual(await visibleEmail(editor.client, member.id), null, "An editorial role cannot read the roster");
    const revokeLocal = await fixture.grantProfilePolicy(editor, "Lokalteam-Mitglied");
    assertEqual(await visibleEmail(editor.client, member.id), null, "A local grant still requires viewer verification");
    await rejects(invite(fixture.localteam.id), /403/);
    const revokeInvite = await fixture.grantProfilePolicy(editor, "Lokalteam-Einladung-Mitglieder");
    await rejects(invite(fixture.localteam.id), /403/);
    await fixture.admin.updateUser(editor.id, { verified: true });
    assertEqual(
      await visibleEmail(editor.client, member.id),
      member.email,
      "A verified editor with a local grant sees the roster",
    );
    await rejects(invite(fixture.localteam.id), /403/);
    await fixture.admin.updateItem("localteams", fixture.localteam.id, { admin_id: editor.id });
    try {
      await rejects(
        fixture.localteamAdmin.client.createItem("editors", {
          invite_email: email,
          localteam_id: fixture.localteam.id,
        }),
        /403/,
      );
      assertEqual(
        await visibleEmail(owner.client, editor.id),
        editor.email,
        "Designating an editor as administrator preserves their visibility",
      );
      await rejects(invite(hiddenLocalteamId), /403/);
      await rejects(invite(fixture.localteam.id, { internal_comment: "Restricted" }), /403/);
      assertEqual(await readInvitedUser(fixture.admin, email), undefined, "Denied invites must leave no account");
      const created = await invite(fixture.localteam.id);
      const invited = await readInvitedUser(fixture.admin, email);
      assert(invited, "Team invite must create an account");
      assertEqual(relationId(created.user_id), invited.id, "Invitation must link the new user");
      assertEqual(roleName(invited), "LokalteamMitglied", "Only an ordinary member can be invited");
      assertEqual(await visibleEmail(editor.client, invited.id), null, "Pending member contacts remain private");
      await revokeLocal();
      await rejects(invite(fixture.localteam.id), /403/);
      assertEqual(
        await visibleEmail(owner.client, editor.id),
        editor.email,
        "Removing a duty leaves active membership intact",
      );
      assertEqual(await visibleEmail(editor.client, member.id), null, "Old sessions must lose email access");
      await revokeInvite();
      await fixture.admin.updateUser(editor.id, { status: "suspended" });
      assertEqual(await visibleEmail(owner.client, editor.id), null, "Suspended accounts leave the roster");
    } finally {
      await fixture.admin.updateItem("localteams", fixture.localteam.id, { admin_id: fixture.localteamAdmin.id });
      await fixture.admin.updateUser(fixture.localteamAdmin.id, { verified: false });
    }
  });

  await runner.step("Add user: deleting the administrator transfers responsibility without verification", async () => {
    assert(hiddenLocalteamId, "Hidden team setup did not run");
    const { admin } = fixture;
    const owner = await fixture.createMemberForTeam(hiddenLocalteamId, "outgoing");
    const successor = await fixture.createMemberForTeam(hiddenLocalteamId, "successor");
    await admin.updateUser(owner.id, { verified: true });
    await admin.updateItem("localteams", hiddenLocalteamId, { admin_id: owner.id });
    const designation = async () =>
      (await admin.readItem<{ admin_id: string | null }>("localteams", hiddenLocalteamId!, ["admin_id"])).admin_id;
    await rejects(successor.client.deleteUser(owner.id), /403/);
    assertEqual(await designation(), owner.id, "A rejected deletion cannot transfer leadership");
    await admin.deleteUser(owner.id);
    assertEqual(await designation(), successor.id, "Latest login succeeds the deleted administrator");
    const user = await admin.request<{ verified: boolean; role: { name: string } }>("GET", "/users/" + successor.id, {
      query: { fields: "verified,role.name" },
    });
    assertEqual(user.verified, false, "Verification must not transfer");
    assertEqual(user.role.name, "LokalteamMitglied", "Succession preserves the primary role");
    await rejects(
      successor.client.createItem("editors", { invite_email: fixture.invitedEmail, localteam_id: hiddenLocalteamId }),
      /403/,
    );
  });

  runner.addManualCheck(
    "add_user_flows",
    `Verify an invitation email to ${fixture.invitedEmail} with subject "Willkommen bei Stadt.Land.Klima!" and an accept-invite link for the Directus backend ${fixture.config.backendUrl}.`,
  );
}
