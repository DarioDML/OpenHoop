const { expect } = require('@jest/globals');
const { isDeepStrictEqual, types } = require('node:util');

/**
 * Jest compares typed arrays one key at a time, which takes seconds for a file's bytes. Node's strict comparison checks type,
 * bytes and own properties at once and never calls equal what Jest calls different, so only its yes counts.
 * Everything else, and with it every failure message, stays with Jest.
 */
function sameTypedArray(a, b) {
  return types.isTypedArray(a) && types.isTypedArray(b) && isDeepStrictEqual(a, b) ? true : undefined;
}

expect.addEqualityTesters([sameTypedArray]);
