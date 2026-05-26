import test from "node:test";
import assert from "node:assert/strict";
import {
  deriveMovementStartMarkersFromAuxPulse,
  shiftMovementStartMarkers,
} from "./live-demo-sig.js";

test("deriveMovementStartMarkersFromAuxPulse returns empty when pulse is missing", () => {
  const markers = deriveMovementStartMarkersFromAuxPulse(null, ["fist", "side"]);
  assert.equal(markers.length, 0);
});

test("deriveMovementStartMarkersFromAuxPulse returns empty when labels are missing", () => {
  const markers = deriveMovementStartMarkersFromAuxPulse(
    { startSec: 10, endSec: 80 },
    []
  );
  assert.equal(markers.length, 0);
});

test("deriveMovementStartMarkersFromAuxPulse creates monotonic starts with default waits", () => {
  const labels = ["fist", "Wrist Flexion", "side", "3-Finger Flexion"];
  const markers = deriveMovementStartMarkersFromAuxPulse(
    { startSec: 100, endSec: 180 },
    labels
  );
  assert.equal(markers.length, labels.length);
  assert.equal(markers[0]?.label, labels[0]);
  assert.equal(markers[0]?.startSec, 105);
  assert.equal(markers[3]?.label, labels[3]);
  assert.equal(markers[3]?.startSec, 157.5);
  for (let i = 1; i < markers.length; i++) {
    assert.ok(markers[i]!.startSec > markers[i - 1]!.startSec);
  }
});

test("deriveMovementStartMarkersFromAuxPulse respects custom waits", () => {
  const labels = ["a", "b", "c"];
  const markers = deriveMovementStartMarkersFromAuxPulse(
    { startSec: 20, endSec: 50 },
    labels,
    { preWaitSec: 2, postWaitSec: 4 }
  );
  assert.equal(markers.length, 3);
  assert.equal(markers[0]?.startSec, 22);
  assert.equal(markers[1]?.startSec, 30);
  assert.equal(markers[2]?.startSec, 38);
});

test("shiftMovementStartMarkers offsets all marker starts", () => {
  const shifted = shiftMovementStartMarkers(
    [
      { label: "a", startSec: 10 },
      { label: "b", startSec: 20.5 },
    ],
    -1.25
  );
  assert.equal(shifted[0]?.startSec, 8.75);
  assert.equal(shifted[1]?.startSec, 19.25);
});
