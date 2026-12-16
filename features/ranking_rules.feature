@stubbed @AC4
Feature: How the weather decides each activity's suitability
  The scoring formula is the developers' choice. These scenarios fix only what any sensible
  formula must do: clear cases far from any threshold, which activity beats which, and how a
  score moves when one thing about the weather changes.

  Suitability bands, best first: excellent, good, fair, poor, unsuitable.
  "At least good" means good or excellent; "at most poor" means poor or unsuitable.

  Open-Meteo is simulated. Weather a scenario does not mention is unremarkable: mild, dry,
  cloudy, light wind, no snow and, on the coast, a small swell.

  Rule: Skiing needs fresh snow and freezing temperatures

    Background:
      Given "Chamonix" is an inland town

    Scenario: Heavy fresh snow at freezing temperatures is good for skiing
      Given the forecast for today is:
        | fresh snow  | 30 cm  |
        | temperature | -4 °C  |
        | snow cover  | 120 cm |
      When I request the activity rankings for "Chamonix"
      Then skiing is at least good today
      And skiing is explained by HEAVY_SNOWFALL today

    Scenario: Rain and a thaw are bad for skiing
      Given the forecast for today is:
        | weather     | heavy rain |
        | rain        | 20 mm      |
        | temperature | 8 °C       |
        | snow cover  | 0 cm       |
      When I request the activity rankings for "Chamonix"
      Then skiing is at most poor today

    Scenario Outline: More fresh snow never makes skiing worse (<less> cm against <more> cm)
      Given the forecast for every day is:
        | temperature | -4 °C  |
        | snow cover  | 100 cm |
      And the forecast for day 1 is:
        | fresh snow | <less> cm |
      And the forecast for day 2 is:
        | fresh snow | <more> cm |
      When I request the activity rankings for "Chamonix"
      Then skiing scores at least as high on day 2 as on day 1

      Examples:
        | less | more |
        | 0    | 10   |
        | 10   | 30   |
        | 30   | 60   |

  Rule: Surfing needs waves that are big enough but not dangerous

    Scenario: Moderate waves with a long period are good for surfing
      Given "Newquay" is a coastal town
      And the forecast for today is:
        | waves       | 1.5 m |
        | wave period | 12 s  |
      When I request the activity rankings for "Newquay"
      Then surfing is at least good today
      And surfing is explained by GOOD_SWELL today

    Scenario: A flat sea is poor for surfing
      Given "Newquay" is a coastal town
      And the forecast for today is:
        | waves       | 0.2 m |
        | wave period | 5 s   |
      When I request the activity rankings for "Newquay"
      Then surfing is at most poor today
      And surfing is explained by SMALL_WAVES today

    Scenario: Dangerously big waves make surfing unsuitable
      Given "Newquay" is a coastal town
      And the forecast for today is:
        | waves       | 6 m  |
        | wave period | 14 s |
      When I request the activity rankings for "Newquay"
      Then surfing is unsuitable today
      And surfing is explained by DANGEROUS_WAVES today

    @Q8
    Scenario: Surfing is unsuitable every day in a place with no sea
      Given "Chamonix" is an inland town
      When I request the activity rankings for "Chamonix"
      Then surfing is unsuitable every day
      And surfing is explained by NO_MARINE_DATA every day

  Rule: Sightseeing outdoors needs good weather; indoors is the better choice when it is bad

    Background:
      Given "Chamonix" is an inland town

    @assumption @Q19
    Scenario: Clear skies and a pleasant temperature favour sightseeing outdoors
      Given the forecast for today is:
        | weather     | clear skies |
        | temperature | 22 °C       |
      When I request the activity rankings for "Chamonix"
      Then outdoor sightseeing is at least good today
      And outdoor sightseeing ranks above indoor sightseeing today
      And outdoor sightseeing is explained by CLEAR_SKIES today

    @assumption @Q19
    Scenario: Heavy rain favours sightseeing indoors
      Given the forecast for today is:
        | weather | heavy rain |
        | rain    | 20 mm      |
      When I request the activity rankings for "Chamonix"
      Then indoor sightseeing ranks above outdoor sightseeing today
      And outdoor sightseeing is explained by HEAVY_RAIN today

    Scenario Outline: More rain never makes sightseeing outdoors better (<less> mm against <more> mm)
      Given the forecast for day 1 is:
        | rain | <less> mm |
      And the forecast for day 2 is:
        | rain | <more> mm |
      When I request the activity rankings for "Chamonix"
      Then outdoor sightseeing scores no higher on day 2 than on day 1

      Examples:
        | less | more |
        | 0    | 5    |
        | 5    | 20   |
        | 20   | 50   |

  Rule: A thunderstorm makes every outdoor activity unsuitable, whatever else the weather does

    @assumption @Q13
    Scenario Outline: A <weather> makes surfing and sightseeing outdoors unsuitable
      The only boundary these scenarios pin down is the one the rule names: the three WMO
      thunderstorm codes. The rest of the day is good, so only the storm can explain the result.

      Given "Newquay" is a coastal town
      And the forecast for today is:
        | weather     | <weather> |
        | temperature | 22 °C     |
        | waves       | 1.5 m     |
        | wave period | 12 s      |
      When I request the activity rankings for "Newquay"
      Then surfing is unsuitable today
      And outdoor sightseeing is unsuitable today
      And surfing is explained by THUNDERSTORM today
      And indoor sightseeing ranks first today

      Examples:
        | weather                                |
        | thunderstorm (WMO 95)                  |
        | thunderstorm with slight hail (WMO 96) |
        | thunderstorm with heavy hail (WMO 99)  |

    @assumption @Q13
    Scenario: A thunderstorm makes skiing unsuitable even with fresh snow
      Given "Chamonix" is an inland town
      And the forecast for today is:
        | weather     | thunderstorm (WMO 95) |
        | fresh snow  | 30 cm                 |
        | temperature | -4 °C                 |
        | snow cover  | 120 cm                |
      When I request the activity rankings for "Chamonix"
      Then skiing is unsuitable today
      And skiing is explained by THUNDERSTORM today
