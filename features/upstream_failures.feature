@stubbed @resilience @Q12
Feature: What the API says when Open-Meteo lets it down
  Open-Meteo is a dependency the API does not control. When it fails, the API must never return
  a misleading 200. It says which kind of failure it was, so a client knows whether to retry.
  The one exception: if only the marine forecast fails, the other three activities are still
  worth showing.

  Scenario Outline: A forecast that <failure> becomes a 502
    Given "Chamonix" is an inland town
    And Open-Meteo's forecast <failure>
    When I request the activity rankings for "Chamonix"
    Then the response is a 502 problem with code UPSTREAM_ERROR

    Examples:
      | failure                      |
      | responds with a server error |
      | returns a malformed body     |
      | returns only 5 days          |

  Scenario: A forecast that does not arrive in time becomes a 504, without keeping the client waiting
    Given "Chamonix" is an inland town
    And Open-Meteo's forecast does not respond in time
    When I request the activity rankings for "Chamonix"
    Then the response is a 504 problem with code UPSTREAM_TIMEOUT
    And the response arrived within the configured upstream timeout plus 1 second

  @Q21
  Scenario: A rate-limited forecast becomes a 503 that says when to retry
    Given "Chamonix" is an inland town
    And Open-Meteo's forecast is rate-limiting requests
    When I request the activity rankings for "Chamonix"
    Then the response is a 503 problem with code UPSTREAM_RATE_LIMITED
    And the response says when to retry

  @assumption
  Scenario: A marine forecast failure affects only surfing
    Given "Newquay" is a coastal town
    And Open-Meteo's marine forecast responds with a server error
    When I request the activity rankings for "Newquay"
    Then the response matches the API contract
    And surfing is unknown every day
    And surfing has no score every day
    And surfing is explained by MARINE_DATA_UNAVAILABLE every day
    And surfing ranks last every day
    And skiing, outdoor sightseeing and indoor sightseeing still have a score every day

  @AC1 @AC2
  Scenario: A place search failure becomes a 502
    Given Open-Meteo's place search responds with a server error
    When I search for "Lond"
    Then the response is a 502 problem with code UPSTREAM_ERROR
