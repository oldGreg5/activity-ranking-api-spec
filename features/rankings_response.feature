@stubbed
Feature: The shape of a 7-day activity ranking
  Whatever the weather, a ranking always covers the same grid: 7 local days, and on each day all
  four activities ranked from 1 to 4, each with a suitability and the reasons for it.

  Open-Meteo is simulated. Weather a scenario does not mention is unremarkable: mild, dry,
  cloudy, light wind, no snow and, on the coast, a small swell.

  @AC3
  Scenario: The forecast is fetched from Open-Meteo for the chosen place, for 7 days
    Given "Newquay" is a coastal town
    When I request the activity rankings for "Newquay"
    Then Open-Meteo's forecast was asked for the weather at "Newquay" covering the 7 days
    And Open-Meteo's marine forecast was asked for the sea at "Newquay" covering the same 7 days

  @AC5
  Scenario: Every day ranks every activity, with the details a traveller needs
    Given "Newquay" is a coastal town
    When I request the activity rankings for "Newquay"
    Then the response matches the API contract
    And every day ranks all four activities from 1 to 4
    And every ranking states its date, activity, suitability and at least one reason

  @AC4 @Q10
  Scenario: Ranks follow the scores, and ties keep a fixed order
    Given "Newquay" is a coastal town
    When I request the activity rankings for "Newquay"
    Then on every day the ranks follow the scores, highest first
    And on every day tied scores keep the order skiing, surfing, outdoor sightseeing, indoor sightseeing

  @AC5 @Q6 @Q7
  Scenario Outline: The 7 days start today in <town>'s own time zone (<time zone>)
    Apia is 13 hours ahead of UTC and Pago Pago 11 hours behind, so at any hour of the day at
    least one of them is on a different date from UTC. An API that uses UTC dates, or the
    server's own date, fails at least one of these examples whenever the suite runs.

    Given "<town>" is a coastal town in the "<time zone>" time zone
    When I request the activity rankings for "<town>"
    Then the rankings cover 7 consecutive days starting today in the "<time zone>" time zone

    Examples:
      | town      | time zone         |
      | Apia      | Pacific/Apia      |
      | Pago Pago | Pacific/Pago_Pago |

  @AC3 @Q6
  Scenario Outline: Surf conditions land on the same local day as the weather in <town>
    Open-Meteo's forecast and marine APIs each default to GMT. If only one of the two requests
    asks for local time, the waves end up on the wrong day, or one end of the week has no sea
    data at all. Checking which days the marine request covered catches both, at any hour.

    Given "<town>" is a coastal town in the "<time zone>" time zone
    And the forecast for day 3 is:
      | waves       | 1.5 m |
      | wave period | 12 s  |
    When I request the activity rankings for "<town>"
    Then surfing scores highest on day 3
    And Open-Meteo's marine forecast was asked for the sea at "<town>" covering the same 7 days

    Examples:
      | town      | time zone         |
      | Apia      | Pacific/Apia      |
      | Pago Pago | Pacific/Pago_Pago |

  @assumption @Q18
  Scenario: Responses credit the sources of the data
    Given "Chamonix" is an inland town
    When I request the activity rankings for "Chamonix"
    Then the weather data is credited to Open-Meteo
    And the place data is credited to GeoNames

  @Q1
  Scenario: An unknown place is not found
    Given no place has the id 999999999
    When I request the activity rankings for the place with id 999999999
    Then the response is a 404 problem with code LOCATION_NOT_FOUND
