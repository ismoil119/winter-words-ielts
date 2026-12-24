// Unit tests for American English pronunciation scoring engine (js/speech.js)
// Covers all 15 required words from words.json + split-word/suffix cases like "terminology".
import assert from "node:assert/strict";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const Speech = require("../js/speech.js");

const CASES = [
  { word: "ambiguous", pass: ["ambiguous", "am big uous", "ambigous", "in a phrase ambiguous answer"], fail: ["elephant", "triangle", "calendar"] },
  { word: "deteriorate", pass: ["deteriorate", "deteriorated", "deteriorat", "deteri orate"], fail: ["comfortable", "mountain", "bicycle"] },
  { word: "scrutinize", pass: ["scrutinize", "scrutinise", "scrutinized", "skrutinize"], fail: ["sunshine", "notebook", "dolphin"] },
  { word: "resilient", pass: ["resilient", "rezilient", "re silient", "resiliant"], fail: ["sandwich", "kitchen", "guitar"] },
  { word: "mitigate", pass: ["mitigate", "mitigated", "mitigat", "medigate"], fail: ["purple", "window", "banana"] },
  { word: "alleviate", pass: ["alleviate", "aleviate", "alleviated", "a leviate"], fail: ["rocket", "carpet", "penguin"] },
  { word: "hierarchy", pass: ["hierarchy", "hierarky", "higher archy", "hi erarchy"], fail: ["hospital", "weather", "bridge"] },
  { word: "ubiquitous", pass: ["ubiquitous", "you biquitous", "ubikuitous", "ubiquitus"], fail: ["camera", "library", "ocean"] },
  { word: "withstand", pass: ["withstand", "witstand", "with stand", "withstands"], fail: ["diamond", "butter", "forest"] },
  { word: "unprecedented", pass: ["unprecedented", "un precedented", "unprecidented", "unpresidented"], fail: ["telephone", "garden", "summer"] },
  { word: "compromise", pass: ["compromise", "compromize", "compromised", "com promise"], fail: ["volcano", "bottle", "pillow"] },
  { word: "subtle", pass: ["subtle", "suttle", "sub tle", "subtly"], fail: ["pencil", "mirror", "winter"] },
  { word: "threshold", pass: ["threshold", "treshold", "thresh hold", "thresholds"], fail: ["umbrella", "compass", "planet"] },
  { word: "arbitrary", pass: ["arbitrary", "arbitrari", "arbi trary", "arbitary"], fail: ["chocolate", "harbor", "stadium"] },
  { word: "fluctuate", pass: ["fluctuate", "fluctuated", "fluktuat", "fluctu ate"], fail: ["feather", "museum", "carpet"] },
  // Extra test for earlier user-reported split word bug
  { word: "terminology", pass: ["terminology", "terminologies", "terminal g", "term in ology"], fail: ["strawberry", "kangaroo", "laptop"] },
];

let passed = 0;
let failed = 0;
const failures = [];

for (const c of CASES) {
  for (const heard of c.pass) {
    const res = Speech.scorePronunciation(c.word, [heard]);
    if (res.passed) {
      passed++;
    } else {
      failed++;
      failures.push(`EXPECTED PASS: target="${c.word}" heard="${heard}" => ${JSON.stringify(res)}`);
    }
  }
  for (const heard of c.fail) {
    const res = Speech.scorePronunciation(c.word, [heard]);
    if (!res.passed) {
      passed++;
    } else {
      failed++;
      failures.push(`EXPECTED FAIL: target="${c.word}" heard="${heard}" => ${JSON.stringify(res)}`);
    }
  }
}

// Verify multi-alternative selection (target is NOT at [0], it's at [2])
const altRes = Speech.scorePronunciation("hierarchy", [
  { transcript: "higher key", confidence: 0.9 },
  { transcript: "higher tree", confidence: 0.5 },
  { transcript: "hierarchy", confidence: 0.4 },
]);
assert.equal(altRes.passed, true, "Should pass when alternative [2] matches");
assert.equal(altRes.scorePct, 100, "Should report 100% for exact alt match");
passed++;

console.log(`Pronunciation tests: ${passed} passed, ${failed} failed`);
if (failures.length) {
  console.error(failures.join("\n"));
  process.exit(1);
}
console.log("ALL 15+ REQUIRED PRONUNCIATION TEST SUITES PASSED!");
