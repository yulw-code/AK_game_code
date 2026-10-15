(function (root) {
  "use strict";
  const results = [];
  const ids = Array.from({ length: 12 }, (_, i) => `card-${i + 1}`);
  function assert(value, message) { if (!value) throw new Error(message); }
  function equal(a, b) { assert(JSON.stringify(a) === JSON.stringify(b), `Expected ${JSON.stringify(b)}, received ${JSON.stringify(a)}`); }
  function test(name, run) {
    try { run(); results.push({ name, pass: true }); }
    catch (error) { results.push({ name, pass: false, error: error.message }); }
  }
  test("Initial deal transfers five unique cards out of the deck", () => {
    const s = root.CardGame.create(ids);
    equal(s.hand, ["card-1", "card-2", "card-3", "card-4", "card-5"]);
    equal(s.deck.length, 7);
    equal(new Set([...s.hand, ...s.deck]).size, 12);
  });
  test("Draw transfers one card without mutating the previous state", () => {
    const s = root.CardGame.create(ids), snapshot = JSON.stringify(s);
    const next = root.CardGame.reduce(s, { type: "draw" });
    equal(next.hand.length, 6); equal(next.deck.length, 6);
    equal(next.hand[5], "card-6"); equal(JSON.stringify(s), snapshot);
  });
  test("Hand limit rejects an eleventh card without consuming the deck", () => {
    let s = root.CardGame.create(ids);
    for (let i = 0; i < 5; i++) s = root.CardGame.reduce(s, { type: "draw" });
    s = root.CardGame.reduce(s, { type: "draw" });
    equal(s.hand.length, 10); equal(s.deck, ["card-11", "card-12"]);
    equal(s.notice, "full");
  });
  test("Invalid and concurrent drags cannot replace the held card", () => {
    let s = root.CardGame.create(ids);
    equal(root.CardGame.reduce(s, { type: "begin", id: "missing" }).dragging, null);
    s = root.CardGame.reduce(s, { type: "begin", id: "card-1" });
    s = root.CardGame.reduce(s, { type: "begin", id: "card-2" });
    equal(s.dragging, "card-1");
    equal(root.CardGame.reduce(s, { type: "draw" }).hand.length, 5);
  });
  test("Cancellation restores the unchanged hand and clears the drag", () => {
    let s = root.CardGame.create(ids);
    s = root.CardGame.reduce(s, { type: "begin", id: "card-3" });
    s = root.CardGame.reduce(s, { type: "cancel" });
    equal(s.dragging, null); equal(s.hand, ids.slice(0, 5)); equal(s.played, []);
  });
  test("Play only commits the held card once", () => {
    let s = root.CardGame.create(ids);
    equal(root.CardGame.reduce(s, { type: "play" }).played, []);
    s = root.CardGame.reduce(s, { type: "begin", id: "card-2" });
    s = root.CardGame.reduce(s, { type: "play" });
    s = root.CardGame.reduce(s, { type: "play" });
    equal(s.hand, ["card-1", "card-3", "card-4", "card-5"]);
    equal(s.played, ["card-2"]); equal(s.dragging, null);
  });
  test("Exhausting the deck preserves every card and reports empty", () => {
    let s = root.CardGame.create(ids);
    for (let i = 0; i < 12; i++) {
      if (s.hand.length) {
        s = root.CardGame.reduce(s, { type: "begin", id: s.hand[0] });
        s = root.CardGame.reduce(s, { type: "play" });
      }
      s = root.CardGame.reduce(s, { type: "draw" });
    }
    equal(s.deck, []); equal(s.hand, []); equal(s.played.length, 12);
    equal(new Set(s.played).size, 12); equal(s.notice, "empty");
  });
  test("Reset restores the original deal after playing and drawing", () => {
    let s = root.CardGame.create(ids);
    s = root.CardGame.reduce(s, { type: "begin", id: "card-1" });
    s = root.CardGame.reduce(s, { type: "play" });
    s = root.CardGame.reduce(s, { type: "draw" });
    s = root.CardGame.reduce(s, { type: "reset" });
    equal(s.hand, ids.slice(0, 5)); equal(s.deck, ids.slice(5));
    equal(s.played, []); equal(s.dragging, null);
  });
  root.cardTestResults = results;
  if (typeof document !== "undefined") {
    const list = document.getElementById("results");
    results.forEach(r => {
      const li = document.createElement("li");
      li.textContent = `${r.pass ? "PASS" : "FAIL"} — ${r.name}${r.error ? `: ${r.error}` : ""}`;
      li.style.color = r.pass ? "#8ed5ab" : "#ff8790"; list.append(li);
    });
    document.title = `${results.filter(r => r.pass).length}/${results.length} tests passed`;
    document.getElementById("summary").textContent = document.title;
  }
})(globalThis);
