@stubbed @AC1 @Q2
Feature: Get activity rankings by city or town name
  A client that only has a name can ask for rankings directly. If the name could mean several
  places, the API does not guess: it answers 300 Multiple Choices and lets the traveller choose.
  Guessing would silently give a traveller in Ontario the weather for England.

  Scenario: A name that matches one place returns that place's rankings
    Given "Chamonix" is an inland town
    When I request activity rankings by the name "Chamonix"
    Then I get the 7-day activity rankings for "Chamonix"

  @assumption @Q16
  Scenario: Places that are not towns do not make a name ambiguous
    Given Open-Meteo's place search knows these places, in this order:
      | name                     | country        | region  | kind    |
      | Newquay                  | United Kingdom | England | town    |
      | Newquay Cornwall Airport | United Kingdom | England | airport |
    When I request activity rankings by the name "Newquay"
    Then I get the 7-day activity rankings for "Newquay"

  Scenario: A name that matches several places asks the traveller to choose
    Given Open-Meteo's place search knows these places, in this order:
      | name   | country        | region   | kind    |
      | London | United Kingdom | England  | capital |
      | London | Canada         | Ontario  | town    |
      | London | United States  | Kentucky | town    |
    When I request activity rankings by the name "London"
    Then I am asked to choose between:
      | name   | country        | region   |
      | London | United Kingdom | England  |
      | London | Canada         | Ontario  |
      | London | United States  | Kentucky |
    And each choice links to its own activity rankings
    And Open-Meteo's forecast was not asked anything

  Scenario: A name that matches no place is not found
    Given "London" is a town
    When I request activity rankings by the name "Atlantis"
    Then the response is a 404 problem with code LOCATION_NOT_FOUND

  @Q14
  Scenario: An invalid name is rejected before Open-Meteo is called
    Given "London" is a town
    When I request activity rankings by the name "L"
    Then the request is rejected as invalid, naming the "city" parameter
    And Open-Meteo was not asked anything
