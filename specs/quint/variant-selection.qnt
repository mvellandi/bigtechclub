// A finite model of one selected variant and two other matching previews.
module variantSelection {
  pure val primary = "primary"
  pure val others = Set("second", "third")
  pure val matching = Set(primary, "second", "third")
  var selected: Set[str]
  var scope: str

  pure def classify(s: Set[str]): str = if (s == Set(primary)) "this" else if (s == matching) "all" else "some"
  action setSelection(target: Set[str]): bool = all { selected' = target, scope' = classify(target) }

  action init = setSelection(Set(primary))
  action selectOne = setSelection(Set(primary))
  action selectAll = setSelection(matching)
  action toggleSecond = setSelection(if (selected.contains("second")) selected.exclude(Set("second")) else selected.union(Set("second")))
  action toggleThird = setSelection(if (selected.contains("third")) selected.exclude(Set("third")) else selected.union(Set("third")))
  action step = any { selectOne, selectAll, toggleSecond, toggleThird }

  val state = scope
  val pressed = if (state == "this") "false" else if (state == "all") "true" else "mixed"
  val selectionValid = selected.contains(primary) and selected.subseteq(matching)
  val pressedMatchesSelection = (pressed == "false") == (selected == Set(primary)) and
    (pressed == "true") == (selected == matching) and
    (pressed == "mixed") == (selected != Set(primary) and selected != matching)
}
