# The guide: how this repository works, from the top down

This guide is for anyone joining the project: a tester, a developer, a lead. It assumes you know
what an API and an automated test are. It does **not** assume you have built a BDD suite for a
system that does not exist yet.

The ticket's five acceptance criteria, and the scenarios that test each one, are listed in
[acceptance-criteria.md](../acceptance-criteria.md).

Counts quoted in the guide (scenarios, steps, tests, mutants, run times) were checked against
the code and real runs when it was written, on 17 Dec 2026. If they differ from what you see, the
code is right; please update the guide.

## Read it like a map: zoom in one level at a time

Each level is complete on its own. Stop at the level you need; go deeper when you want to.

| Level | File                                                     | Question it answers                                                      | Time   |
| ----- | -------------------------------------------------------- | ------------------------------------------------------------------------ | ------ |
| 0     | [The story](0-the-story.md)                              | What is this, in one minute?                                             | 5 min  |
| 1     | [The big picture](1-the-big-picture.md)                  | What are the moving parts, and why does each exist?                      | 20 min |
| 2     | [One scenario, end to end](2-one-scenario-end-to-end.md) | What happens when one scenario runs? What is "red for the right reason"? | 30 min |
| 3     | [The parts in depth](3-the-parts-in-depth.md)            | How does each part work, and what would go wrong without it?             | 1–2 h  |
| 4     | [Code walk-through](4-code-walkthrough.md)               | Which file, which line, does what?                                       | 1–2 h  |

Then, to work on it: [Working on the suite](working-on-the-suite.md) has the everyday
commands, recipes for common changes, a debugging table and hands-on exercises.

Keep the [glossary](glossary.md) open while you read: every term in **bold** the first time it
appears is defined there.

## Three ways to see the same thing

People understand systems differently, so the guide shows the same system three ways:

1. **Pictures**: diagrams at every level.
2. **Stories**: analogies and worked examples ("follow one scenario through every file").
3. **Hands-on**: exercises in [Working on the suite](working-on-the-suite.md), with answers hidden under "Show answer", and an
   [interactive explorer](explorer.html) with a drill-down map, a step-through of one scenario,
   and self-check flashcards. GitHub shows an HTML file as source, so download it, or open it
   from a clone, in a browser.

## A suggested path

- **First hour:** Levels 0, 1 and 2. You will be able to explain the repo to someone else.
- **First day:** Level 3, then the exercises in Working on the suite. You will be able to change
  it safely.
- **First week:** Level 4. You will be able to explain every decision and find its code.

## The five sentences to remember

1. The API does not exist yet; **the tests describe it**, and they fail until it is built.
2. They fail **for the right reason**: every failure says what was expected, in business words.
3. A **simulator** stands in for Open-Meteo, so every scenario controls the weather exactly.
4. The simulator must give the same answers as **recorded real Open-Meteo** (every PR), and the
   recordings are re-checked against the real service daily, so it cannot drift into fiction.
5. The tests are **tested themselves**: they pass against a reference implementation and catch
   11 deliberately planted bugs.
