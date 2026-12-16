# Mail monitoring independent of SMTP

The [Directus dependency check](../src/directus/extensions/custom-slk-interfaces/src/security-audit/index.ts)
runs every five minutes. It calls Directus's internal health service once, including Nodemailer's
SMTP verification. An internal system context gives the scheduled check access to the individual
dependency results. No HTTP client receives that context. The hook saves only the current timestamp
and a fixed SMTP outcome in a private, mode 0600 file on the container's temporary filesystem.
The [host timer](../podman/logging/monitoring/mail/slk-mail-monitor@smtp.timer) reads this result
45 seconds after each five-minute boundary. It ignores results from earlier intervals. The
[host runner](../bin/cli/mail-monitor.ts) sends numeric samples to the loopback
[vmagent import endpoint](https://docs.victoriametrics.com/victoriametrics/vmagent/).

Central vmalert sends alerts and recoveries through the existing Alertmanager Discord receiver.
A mail outage does not block Discord. Installing the timers and rules is a separate release step.
The monitors have no email recipient and send no test messages.

## Daily log reports

The analyser runs once a day at 05:00 UTC for the preceding 24 hours. The normal run submits
the rule-based digest and, when enabled, a separate Mistral report. The 30-minute grace period
matches the analyser's execution budget.

The [digest monitor](../podman/logging/monitoring/mail/slk-mail-monitor@digest.timer) runs at
minutes 02, 12, 22, 32, 42 and 52 of each hour. It reads the local service journal and looks
for one `mail.sent` event per expected report with the right `window_end`. It counts duplicates
once and never starts the analyser, invokes the model or resends a report. Through 05:22 UTC
it still checks the previous day's window. At 05:32 UTC it checks today's run for the first
time. Later checks detect late submissions and recovery. The regular measurements also reveal
a stopped monitor. Missing samples for 25 minutes trigger the monitoring warning after its hold time.

A submission record establishes that the analyser reported sending the email. Inbox arrival
remains unverified. Partial log coverage can coexist with both submission records.

## Signals and limitations

| Check             | What it establishes                                                                                                                                                                                                                               | When to investigate                                                                                                                                                                                                                                                 |
| ----------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| SMTP              | Every five minutes, [Nodemailer verification](https://nodemailer.com/smtp) exercises the configured relay, including implicit TLS and login when the relay advertises AUTH. The existing Directus check is the only scheduled login per instance. | Inspect connection failures and two authentication failures within 12 minutes when the latest also failed. Shorter outages between checks can be missed. The check cannot prove sender acceptance or inbox delivery.                                                |
| Monitor freshness | The host reads only a sample from the current interval. The 12-minute SMTP window accommodates two scheduled checks plus delay.                                                                                                                   | Check missing samples, configuration, the Directus container, timer and vmagent.                                                                                                                                                                                    |
| Daily log reports | Check the journal for both expected submissions every ten minutes.                                                                                                                                                                                | Inspect a missing record, rotated journal or stopped analyser. Check the outbox before resending.                                                                                                                                                                   |
| Stalwart          | The existing probes cover readiness, web, LDAP, SMTP 25/587 and IMAPS 993. The mail rules check prolonged readiness failures and missing samples.                                                                                                 | Verify the relay and application path separately. Keep SMTP outside CMS liveness.                                                                                                                                                                                   |
| Queue             | Growth requires the [Stalwart queue depth gauge](https://stalw.art/docs/ref/metrics/) to exceed 20 messages and grow by more than ten over 15 minutes for ten minutes.                                                                            | The inspected exporter lacked `stalwart_queue_messages`. Until it is exposed, only the stall rule can run. It flags more than five authenticated messages queued over 30 minutes with no recorded deliveries. Enqueue counters alone cannot establish queue length. |
| Notifications     | Scrape Alertmanager's aggregate notification failures and detect a missing scrape target.                                                                                                                                                         | Discord is the only notification channel for these alerts. Check Alertmanager directly if Discord is unavailable.                                                                                                                                                   |

## Application hosts

Use the deployment account with access to the intended rootless Directus container. Install only
after the normal release includes the updated Directus dependency check. Use a supported Node 24+
runtime on each timer host. The service searches `~/.local/lib/slk`, `/usr/local/lib/slk` and the
standard binary directories. The current staging and data2 noninteractive shells require a Node runtime
to be provisioned. The runner has no npm dependencies.

From the released repository on each application host, install the following files using the normal
host configuration process. The timer units are under [the mail monitoring directory](../podman/logging/monitoring/mail/).

```bash
units=podman/logging/monitoring/mail
install -d -m 0700 ~/.local/lib/slk ~/.config/slk ~/.config/systemd/user
install -m 0600 bin/cli/mail-monitor.ts ~/.local/lib/slk/
install -m 0644 "$units/slk-mail-monitor@.service" "$units/slk-mail-monitor@smtp.timer" ~/.config/systemd/user/
```

Set `~/.config/slk/mail-monitor.env` mode 0600 with the correct project and environment.
For example, the staging host uses these values.

```dotenv
SLK_PODMAN_PROJECT=slk-podman-staging
SLK_MAIL_ENVIRONMENT=staging
```

Use the actual production Compose prefix and `SLK_MAIL_ENVIRONMENT=production` on production.
The runner derives the container name by appending `_directus_1`. Never duplicate SMTP credentials
in this file. Directus uses the existing private mail settings. The monitor requires SMTP credentials
and implicit TLS with certificate verification. Development's sendmail sink is deliberately ineligible.
Wait for a scheduled check to finish before starting the timer. Confirm that the relay advertises
AUTH when provisioning it. The host runner never connects to SMTP.

```bash
systemctl --user daemon-reload
systemctl --user start slk-mail-monitor@smtp.service
systemctl --user enable --now slk-mail-monitor@smtp.timer
```

Check for fixed outcomes only. An unsuccessful invocation exits nonzero after reporting its measurement.
Ensure the deployment account's user manager persists across logouts.

## Monitoring host

On data2 install the same host entrypoint and service template with
[the digest timer](../podman/logging/monitoring/mail/slk-mail-monitor@digest.timer) under the account
running `ai-log-digest.service`. Enable `slk-mail-monitor@digest.timer` after a successful manual check.
No application environment file is required here. Only set `SLK_EXPECT_MISTRAL=false` when the Mistral
report is intentionally disabled. The checker reads the existing journal without opening an outbox,
starting a second digest or triggering a retry.

Merge the [scrape job](../podman/logging/monitoring/mail/scrape.yaml) into the existing
`monitoring/central/scrape-data2.yaml` scrape list. Validate the complete vmagent configuration
and reload it. Confirm `up{job="slk-alert-delivery"} == 1`. Confirm that
`slk_mail_check_timestamp_seconds` advances for SMTP on `slk-staging` and `slk-prod` and for the digest
on `slk-data2`. Merge the [rule group](../podman/logging/monitoring/mail/rules.yaml) into the central
`rules.yaml` groups, validate the full file with vmalert's dry-run mode, reload and inspect rule health.
Preserve existing groups, secrets, receiver settings and routing. Installing the rules ahead of the
timers intentionally reports missing monitors.

## Rollback

Remove only the added rule group and scrape job, validate and reload. Disable the relevant user
timers with `systemctl --user disable --now`. Keep existing mail readiness probes, Discord and
the staging watchdog.
