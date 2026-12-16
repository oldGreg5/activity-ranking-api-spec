@live
Feature: Live smoke test against the real Open-Meteo
  Opt-in only (npm run test:live). The weather is real, so these scenarios assert only what holds
  for any weather: the grid, the dates, the contract. Never a suitability or a score.

  Scenario Outline: Real weather for <town> gives a complete, valid ranking
    Given the API is using the real Open-Meteo
    When I request activity rankings by the name "<town>"
    Then the response matches the API contract
    And the rankings cover 7 consecutive days starting today in the place's own time zone
    And every day ranks all four activities from 1 to 4
    And every ranking states its date, activity, suitability and at least one reason
    And on every day the ranks follow the scores, highest first

    Examples:
      | town     |
      | Chamonix |
      | Newquay  |
