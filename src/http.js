// An error whose message is safe to show to the client.
function httpError(status, message) {
  const err = new Error(message);
  err.status = status;
  err.expose = true;
  return err;
}

// Read a positive integer id, or throw 400.
function toId(value, label = 'id') {
  const n = Number(value);
  if (!Number.isInteger(n) || n <= 0) throw httpError(400, `Invalid ${label}.`);
  return n;
}

// Trimmed string with max length; required unless allowEmpty.
function str(value, label, { max = 200, required = true } = {}) {
  const s = value == null ? '' : String(value).trim();
  if (required && !s) throw httpError(400, `${label} is required.`);
  if (s.length > max) throw httpError(400, `${label} must be at most ${max} characters.`);
  return s;
}

module.exports = { httpError, toId, str };
