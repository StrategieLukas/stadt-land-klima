import { test } from "node:test";
import assert from "node:assert/strict";
import { languages, userSurvey } from "./userSurvey.ts";

test("survey drafts have equivalent fields, no sender details and no automatic copies", () => {
  const keys = new Set<string>();
  for (const language of languages.options) {
    const { page, block } = userSurvey(language);
    assert.equal(page.status, "draft");
    assert.equal(block.entity_uuid, page.id);
    assert.equal(block.options.sendCopy, false);
    keys.add(block.options.formKey);
    const fields = block.props.fields;
    assert.deepEqual(
      fields.map((f) => f.options.fieldName),
      ["discovery", "audience", "other", "design", "features", "wishes", "participation", "barrier", "support"],
    );
    assert.equal(new Set(fields.flatMap((field) => [field.uuid, field.props.label[0].uuid])).size, 18);
    assert.deepEqual(
      fields.filter((f) => f.options.required).map((f) => f.options.fieldName),
      ["design", "features"],
    );
    for (const field of fields) {
      assert.ok(["select", "textarea"].includes(field.options.fieldType));
      assert.ok(field.props.label[0].props.text);
      if (field.options.fieldType === "select") assert.ok(field.options.choices.split("\n").length >= 4);
    }
  }
  assert.equal(keys.size, 3);
});
