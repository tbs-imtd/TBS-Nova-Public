const { randomUUID } = require('node:crypto');

// Identify this process lifetime without exposing container names or network addresses.
const replicaId = randomUUID();

/** @type {import('express').RequestHandler} */
function replicaHeader(_req, res, next) {
  res.set('X-Nova-Replica', replicaId);
  next();
}

module.exports = replicaHeader;
