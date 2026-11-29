import { strict as assert } from "node:assert";
import { test } from "node:test";
import { insertInReleaseOrder, pickNextMovie } from "./movies.js";

test("groups are weighted by remaining films and advance in order", () => {
  const first = { title: "First", watched: false };
  const second = { title: "Second", watched: false };
  const third = { title: "Third", watched: false };
  const other = { title: "Other", watched: false };
  const entries = [{ movies: [first, second, third] }, { movies: [other] }];
  assert.equal(pickNextMovie(entries, () => 0.74), first);
  assert.equal(pickNextMovie(entries, () => 0.75), other);
  first.watched = true;
  assert.equal(pickNextMovie(entries, () => 0), second);
  second.watched = true;
  third.watched = true;
  other.watched = true;
  assert.equal(pickNextMovie(entries), null);
});

test("new group members are inserted by release year without sorting existing members", () => {
  const movies = [{ year: "2000" }, { year: "1990" }];
  insertInReleaseOrder(movies, { year: "1995" });
  assert.deepEqual(movies.map((movie) => movie.year), ["1995", "2000", "1990"]);
  insertInReleaseOrder(movies, { year: "" });
  assert.equal(movies.at(-1).year, "");
});
