// Score-actions validators: isQuizIdEntered / isLocationValid / isHostNameValid only ask "is
// something in the field?", unlike isQuizIdValid, whose format check is advisory and must not gate
// scoring.
"use strict";
const { describe, it, before, after } = require("node:test");
const assert = require("node:assert/strict");
const { loadAppWindow, evalIn } = require("./helpers/load-app");

describe("Required Event Details validators", () => {
  let w;
  const call = (fn, v) => evalIn(w, `${fn}(${JSON.stringify(v)})`);
  before(async () => {
    w = await loadAppWindow();
  });
  after(() => w.close());

  for (const fn of ["isQuizIdEntered", "isLocationValid", "isHostNameValid"]) {
    describe(fn, () => {
      it("accepts any non-blank text, including odd values", () => {
        for (const v of ["x", "Jo", "The Rusty Nail & Grill", "0", "12345", "!!", "é", "  padded  "])
          assert.equal(call(fn, v), true, JSON.stringify(v));
      });
      it("rejects empty, whitespace-only, null and undefined", () => {
        for (const v of ["", " ", "   ", "\t", "\n", "   ", null, undefined])
          assert.equal(call(fn, v), false, JSON.stringify(v));
      });
      it("always returns a real boolean", () => {
        assert.equal(typeof call(fn, "a"), "boolean");
        assert.equal(typeof call(fn, ""), "boolean");
      });
    });
  }

  it("isQuizIdEntered accepts a Quiz ID the format check rejects (format is advisory only)", () => {
    for (const v of ["hello", "123", "AB-", "ABCDEF-1", "AB-12345"]) {
      assert.equal(call("isQuizIdValid", v), false, `${v} should fail the format hint`);
      assert.equal(call("isQuizIdEntered", v), true, `${v} should still count as entered`);
    }
  });
  it("isQuizIdValid accepts the documented shapes", () => {
    for (const v of ["AB-123", "ab123", "ABCDE1234", " AB-1 "]) assert.equal(call("isQuizIdValid", v), true, v);
  });

  describe("canScore gate uses them", () => {
    const base = `gameState = freshState(); gameState.teams = [freshTeam("Ann")]; gameState.teams[0].scoreGuess = 10;
      gameState.meta.quizId = "AB-1"; gameState.meta.hostName = "Hal"; gameState.meta.location = "Pub";`;
    it("passes when all three are entered", () => {
      assert.equal(evalIn(w, `${base} canScore()`), true);
    });
    for (const [field, label] of [["quizId", "Quiz ID"], ["hostName", "Host Name"], ["location", "Location"]]) {
      it(`blocks scoring when ${label} is blank`, () => {
        assert.equal(evalIn(w, `${base} gameState.meta.${field} = "  "; canScore()`), false);
      });
    }
    it("a non-standard Quiz ID does not block scoring", () => {
      assert.equal(evalIn(w, `${base} gameState.meta.quizId = "weird id"; canScore()`), true);
    });
  });
});
