const test = require("node:test");
const assert = require("node:assert/strict");
const {
  START_NEW_HACKATHON_CONFIRMATION,
  createHackathonArchiveSnapshot,
  validateStartNewHackathonConfirmation,
} = require("../lib/hackathon-archive");

test("starting a new hackathon requires the exact confirmation phrase", () => {
  assert.doesNotThrow(() => validateStartNewHackathonConfirmation(START_NEW_HACKATHON_CONFIRMATION));
  assert.throws(() => validateStartNewHackathonConfirmation("start new hackathon"), /exactly to confirm/);
});

test("archive snapshots include cycle records without legacy eligibility data", () => {
  const snapshot = createHackathonArchiveSnapshot({
    eventName: "Hackathon",
    archivedAt: "2026-07-24T00:00:00.000Z",
    settings: [{ settingKey: "hackathon_name_active", settingValue: "Hackathon" }],
    participants: [{ id: 1 }],
    problems: [{ id: 2 }],
    selections: [{ id: 3 }],
    passes: [{ id: 4 }],
    auditLog: [],
    legacyEligibility: [{ participantId: 1 }],
  });

  assert.deepEqual(snapshot.counts, {
    participants: 1,
    problems: 1,
    selections: 1,
    passes: 1,
  });
  assert.deepEqual(Object.keys(snapshot.data).sort(), [
    "auditLog",
    "participants",
    "passes",
    "problems",
    "selections",
    "settings",
  ]);
});
