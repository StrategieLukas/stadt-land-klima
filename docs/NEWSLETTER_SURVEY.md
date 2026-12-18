# Newsletter survey

Invite existing newsletter subscribers who have agreed to receive project news.
Use the same link for everyone in a language group. The public form does not
require an account or a subscriber ID. It can also be opened by anyone with
the link, so interpret responses as self-selected feedback.

## Editorial preparation

From the repository root, preview the German form against an updated local CMS.

```sh
./bin/slk stack compose --env development -- exec -T directus /directus/cli/node_modules/.bin/tsx /directus/cli/seedUserSurvey.ts --language de-DE
```

Append `--create` to create the draft. Existing slugs are left untouched.
The [survey copy](../src/directus/cli/tasks/special/userSurvey.yaml) is the
starting point for editors. The normal importer never publishes a survey.

| Language | Page after publication | Directus form key    |
| -------- | ---------------------- | -------------------- |
| de-DE    | /umfrage               | newsletter_survey_de |
| en-GB    | /survey                | newsletter_survey_en |
| it-IT    | /sondaggio             | newsletter_survey_it |

Review the draft and the site's privacy information with the editorial team.
Check the configured form inbox, access to responses and retention period before
publication. Leave copies to respondents disabled. Only the two satisfaction
questions require answers and both allow “cannot judge”. Free text can contain
personal information. Avoid including subscriber identifiers in links or replies.

After editorial publication, check the page on mobile and desktop, verify its
canonical URL in `/sitemap.xml`, and use that URL for the invitation link.
Publishing and sending the newsletter are separate editorial actions.
Filter `form_responses` by `form_key` for analysis. Close participation by
unpublishing the page after the agreed response period.

## Invitation copy

### Deutsch

**Was fehlt dir auf unserer Website?**

Welche Informationen zu deiner Kommune findest du schnell? Wo kommst du
nicht weiter? Mit neun kurzen Fragen möchten wir herausfinden, was wir auf
der Website verbessern können und was dir den Einstieg in die Bewertung
deiner Kommune erleichtern würde. Du kannst ohne Anmeldung mitmachen.

**Zur Umfrage** · /umfrage

### English

**What’s missing from our website?**

What can you find easily about your municipality? Where do you get stuck?
Our nine questions will help us improve the website and make it easier
to start rating your municipality. You can take part without signing in.

**Take the survey** · /survey

### Italiano

**Cosa manca sul nostro sito?**

Quali informazioni sul tuo comune trovi facilmente? Dove incontri difficoltà?
Con nove domande vogliamo capire come migliorare il sito e rendere più facile
iniziare a valutare il tuo comune. Puoi partecipare senza registrarti.

**Partecipa al sondaggio** · /sondaggio

## Follow-up by channel

| Channel                       | What to learn                                                                                                                                                                                            |
| ----------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Newsletter                    | Compare how people discovered the project, their role, satisfaction, priorities, participation and barriers. Separate the two satisfaction scores and exclude undecided answers from their denominators. |
| Website                       | If follow-up is needed, ask whether visitors found the specific information they came for. No survey overlay is installed.                                                                               |
| Facilitated usability session | Ask participants to find their municipality, explain a score and locate a source. Observe where they get stuck. Recruit separately so survey responses remain unlinked to contact details.               |
