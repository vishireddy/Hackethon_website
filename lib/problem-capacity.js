function parseProblemTeamLimit(value) {
  const raw = String(value ?? "").trim();
  if (!raw) return null;

  if (!/^\d+$/.test(raw)) {
    throw new Error("Selection limit must be a positive whole number, or left blank for unlimited.");
  }

  const limit = Number(raw);
  if (!Number.isSafeInteger(limit) || limit < 1) {
    throw new Error("Selection limit must be a positive whole number, or left blank for unlimited.");
  }

  return limit;
}

function getProblemCapacity(limitValue, selectionCountValue) {
  const teamLimit = parseProblemTeamLimit(limitValue);
  const teamCount = Number(selectionCountValue ?? 0);
  if (!Number.isSafeInteger(teamCount) || teamCount < 0) {
    throw new Error("Problem statement selection count must be a non-negative whole number.");
  }

  return {
    teamLimit,
    teamCount,
    availableSlots: teamLimit === null ? null : Math.max(teamLimit - teamCount, 0),
    isFull: teamLimit !== null && teamCount >= teamLimit,
  };
}

module.exports = {
  getProblemCapacity,
  parseProblemTeamLimit,
};
