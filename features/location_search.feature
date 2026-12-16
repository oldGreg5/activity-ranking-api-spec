@stubbed
Feature: Find a place by name
  A traveller types the name of a city or town, in full or in part, and picks the place they
  mean from a short list. This is the typeahead behind the search box, so it never fetches
  weather.

  Open-Meteo's place search is simulated: each scenario says which places it knows, in its own
  relevance order.

  @AC1
  Scenario: The full name of a town finds that town
    Given "Chamonix" is a town
    When I search for "Chamonix"
    Then the matches are:
      | name     | country | region               |
      | Chamonix | France  | Auvergne-Rhône-Alpes |

  @AC2
  Scenario: Part of a name finds every place that starts with it
    Given Open-Meteo's place search knows these places, in this order:
      | name     | country        | region  | kind    |
      | London   | United Kingdom | England | capital |
      | London   | Canada         | Ontario | town    |
      | Londrina | Brazil         | Paraná  | town    |
    When I search for "Lond"
    Then the matches are:
      | name     | country        | region  |
      | London   | United Kingdom | England |
      | London   | Canada         | Ontario |
      | Londrina | Brazil         | Paraná  |

  @AC2
  Scenario: Places with the same name can be told apart
    Given Open-Meteo's place search knows these places, in this order:
      | name   | country        | region   | kind    |
      | London | United Kingdom | England  | capital |
      | London | Canada         | Ontario  | town    |
      | London | United States  | Kentucky | town    |
    When I search for "London"
    Then every match shows its country, region, coordinates and time zone
    And no two matches have the same display name

  @AC2 @Q17
  Scenario: Matches keep Open-Meteo's relevance order, which is not population order
    Given Open-Meteo's place search knows these places, in this order:
      | name     | country | region  | kind | population |
      | London   | Canada  | Ontario | town | 422324     |
      | Londrina | Brazil  | Paraná  | town | 581382     |
    When I search for "Lond"
    Then the matches are:
      | name     | country | region  |
      | London   | Canada  | Ontario |
      | Londrina | Brazil  | Paraná  |

  @AC2 @Q17
  Scenario: A search returns 5 matches unless asked for more
    Given Open-Meteo's place search knows 12 towns whose names start with "Spring"
    When I search for "Spring"
    Then there are 5 matches

  @AC2 @Q17
  Scenario: A search returns up to 10 matches when asked
    Given Open-Meteo's place search knows 12 towns whose names start with "Spring"
    When I search for "Spring" with a limit of 10
    Then there are 10 matches

  @AC2 @Q17
  Scenario: A badly misspelt name finds nothing
    Given "London" is a town
    When I search for "Lodnon"
    Then there are no matches

  @assumption @Q16
  Scenario: Only populated places are offered, not parks or airports
    Given Open-Meteo's place search knows these places, in this order:
      | name                            | country        | region           | kind    |
      | Pago Pago                       | American Samoa | Eastern District | capital |
      | Pago Pago Park                  | American Samoa | Eastern District | park    |
      | Pago Pago International Airport | American Samoa | Eastern District | airport |
    When I search for "Pago Pago"
    Then the matches are:
      | name      | country        | region           |
      | Pago Pago | American Samoa | Eastern District |

  @assumption @Q16
  Scenario: Ski villages count as places
    Given Open-Meteo's place search knows these places, in this order:
      | name        | country | region               | kind               |
      | Val Thorens | France  | Auvergne-Rhône-Alpes | populated locality |
    When I search for "Val Thorens"
    Then the matches are:
      | name        | country | region               |
      | Val Thorens | France  | Auvergne-Rhône-Alpes |

  @AC1 @Q14
  Scenario Outline: Real place names are accepted as typed: <typed>
    Given "<place>" is a town
    When I search for <typed>
    Then the matches include "<place>"

    Examples:
      | typed            | place          |
      | "  LONDON  "     | London         |
      | "sao paulo"      | São Paulo      |
      | "L'Aquila"       | L’Aquila       |
      | "L’Aquila"       | L’Aquila       |
      | "Val-d'Isère"    | Val d'Isère    |
      | "100 Mile House" | 100 Mile House |

  @Q14
  Scenario Outline: Unusual input is treated as data, not rejected or interpreted: <typed>
    Given "London" is a town
    When I search for <typed>
    Then there are no matches
    And Open-Meteo's place search was asked for exactly that text

    Examples:
      | typed                             |
      | "<script>alert(1)</script>"       |
      | "Robert'); DROP TABLE places; --" |
      | "../../etc/passwd"                |

  @Q14
  Scenario Outline: A search with <query> is rejected before Open-Meteo is called
    Given "London" is a town
    When I search with <query>
    Then the request is rejected as invalid, naming the "query" parameter
    And Open-Meteo was not asked anything

    Examples:
      | query                                  |
      | no query                               |
      | a query of only spaces                 |
      | a 1-character query                    |
      | a 101-character query                  |
      | a query containing a control character |

  @Q14
  Scenario Outline: A search with <query> is accepted
    Given "London" is a town
    When I search with <query>
    Then the search is accepted

    Examples:
      | query                 |
      | a 2-character query   |
      | a 100-character query |

  @Q17
  Scenario Outline: A search with a limit of <limit> is rejected before Open-Meteo is called
    Given "London" is a town
    When I search for "London" with a limit of <limit>
    Then the request is rejected as invalid, naming the "limit" parameter
    And Open-Meteo was not asked anything

    Examples:
      | limit |
      | 0     |
      | 11    |
