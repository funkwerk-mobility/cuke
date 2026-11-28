@spell.docstrings=off @spell.data-tables=off
Feature: Lint a feature file

  Scenario: Report structural and style findings
    Given a feature file containing:
      """
      Feature: Guess the word
        Feature: A game for two players
        # Explain the setup
        Rule: Start a game
          Scenario: Waiting for a player
            Given "a secret word
          Scenario: An empty scenario
      """
    When I lint it with Cuke
    Then the check fails
    And the following lint diagnostics are reported:
      | line | column | severity | rule               |
      | 3    | 3      | warning  | comment            |
      | 2    | 3      | warning  | keyword-in-prose   |
      | 6    | 13     | error    | unterminated-quote |
      | 7    | 5      | error    | empty-scenario     |
