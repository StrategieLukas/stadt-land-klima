import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { parse } from "yaml";
import { digestOutcome, expectedDigest, probeMetrics, probeOutcome } from "./mail-monitor.ts";

test("the digest check uses UTC, honours the grace period and requires each current report once", () => {
  const end = "2026-01-01T05:00:00Z";
  assert.equal(expectedDigest(new Date("2026-01-01T05:29:59Z")), "2025-12-31T05:00:00Z");
  assert.equal(expectedDigest(new Date("2026-01-01T05:30:00Z")), end);
  assert.equal(expectedDigest(new Date("2026-01-02T00:05:00Z")), end);
  const event = (report: string, window_end = end, name = "mail.sent") =>
    JSON.stringify({ event: name, window_end, report, message_id: "secret" }) + "\n";
  const partial =
    "{bad\n" +
    event("digest") +
    event("digest") +
    event("mistral", "2025-12-31T05:00:00Z") +
    event("mistral", end, "mail.ambiguous");
  assert.equal(digestOutcome(partial, end, true), "submission");
  assert.equal(digestOutcome(partial, end, false), "ok");
  assert.equal(digestOutcome(partial + event("mistral"), end, true), "ok");
  assert.equal(digestOutcome("", end, false), "submission");
});

test("probe output and metrics expose fixed labels only and fail closed", () => {
  const now = new Date("2026-12-14T05:00:45Z");
  const started = Date.parse("2026-12-14T05:00:00Z");
  const ok = started + " ok\n";
  assert.equal(probeOutcome(ok, 0, now), "ok");
  assert.equal(probeOutcome(ok, null, now), "unavailable");
  assert.equal(probeOutcome(ok, 1, now), "unavailable");
  assert.equal(probeOutcome(ok, 0, new Date(started + 300_000)), "unavailable");
  assert.equal(probeOutcome(ok, 0, new Date(started - 1)), "unavailable");
  assert.equal(probeOutcome("ok", 0, now), "unavailable");
  const failed = probeMetrics("smtp", "production", probeOutcome(started + " authentication\n", 0, now), now);
  assert.match(failed, /authentication_failed\{host="slk-prod",environment="production",check="smtp"\} 1/);
  const rejected = probeMetrics("smtp", "staging", probeOutcome(ok + "secret 1", 0, now), now);
  assert.doesNotMatch(rejected, /secret/);
  assert.match(rejected, /unavailable\{.*\} 1/);
  assert.match(rejected, /success\{.*\} 0/);
  assert.match(probeMetrics("digest", "monitoring", "ok", now), /host="slk-data2"/);
});

test("mail rules reference the emitted metrics, scrape jobs and timer instances", () => {
  const config = (file: string) =>
    readFileSync(new URL("../../podman/logging/monitoring/mail/" + file, import.meta.url), "utf8");
  const rules = parse(config("rules.yaml")).groups[0].rules as { alert: string; expr: string }[];
  const byName = new Map(rules.map(({ alert, expr }) => [alert, expr]));
  assert.equal(byName.size, rules.length);
  for (const { expr } of rules) {
    for (const name of expr.match(/slk_mail_check_\w+/g) ?? []) {
      assert.ok(probeMetrics("smtp", "production", "ok", new Date()).includes(name));
    }
  }
  assert.match(byName.get("MailAuthenticationFailed")!, /sum_over_time.*>= 2/);
  assert.match(byName.get("MailQueueGrowing")!, /delta\(stalwart_queue_messages/);
  assert.match(byName.get("MailMonitoringMissing")!, /absent_over_time/);
  const job = parse(config("scrape.yaml")).scrape_configs[0].job_name;
  assert.ok(byName.get("DiscordNotificationFailures")!.includes(job));
  assert.match(config("slk-mail-monitor@smtp.timer"), /^OnCalendar=\*-\*-\* \*:00\/5:45 UTC$/m);
  assert.match(config("slk-mail-monitor@digest.timer"), /^OnCalendar=\*-\*-\* \*:02\/10:00 UTC$/m);
  assert.equal(byName.has("MailDeliveryFailed"), false);
  for (const { expr } of rules) {
    assert.doesNotMatch(expr, /check="delivery"/);
    for (const [, minutes] of expr.matchAll(/check="smtp"\}\[(\d+)m\]/g)) {
      assert.ok(Number(minutes) > 10, "keep two SMTP intervals plus scheduling tolerance");
    }
  }
  assert.match(byName.get("MailMonitoringMissing")!, /check="digest"\}\[25m\]/);
});
