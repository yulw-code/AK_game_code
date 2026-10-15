(function (root) {
  "use strict";
  function create(ids) {
    const original = [...new Set(ids)];
    return { original, deck: original.slice(5), hand: original.slice(0, 5), played: [], dragging: null, notice: "ready" };
  }
  function reduce(state, action) {
    if (state.dragging && !["play", "cancel"].includes(action.type)) return state;
    switch (action.type) {
      case "reset": return create(state.original);
      case "draw":
        if (state.hand.length >= 10) return { ...state, notice: "full" };
        if (!state.deck.length) return { ...state, notice: "empty" };
        return { ...state, deck: state.deck.slice(1), hand: [...state.hand, state.deck[0]], notice: "drawn" };
      case "begin":
        return state.hand.includes(action.id) ? { ...state, dragging: action.id, notice: "held" } : state;
      case "cancel": return { ...state, dragging: null, notice: "cancelled" };
      case "play":
        if (!state.dragging) return state;
        return { ...state, hand: state.hand.filter(id => id !== state.dragging), played: [...state.played, state.dragging], dragging: null, notice: "played" };
      default: return state;
    }
  }
  root.CardGame = Object.freeze({ create, reduce });
})(globalThis);
