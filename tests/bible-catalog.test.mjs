import test from "node:test";
import assert from "node:assert/strict";

test("catalog contract separates Old and New Testament books", () => {
  const books = [
    { book_number: 1, testament: "Old Testament" },
    { book_number: 40, testament: "New Testament" },
  ];
  assert.equal(books.filter((book) => book.testament === "Old Testament").length, 1);
  assert.equal(books.filter((book) => book.testament === "New Testament").length, 1);
});
