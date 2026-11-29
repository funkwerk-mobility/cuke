@spell.docstrings=off @spell.data-tables=off @spell.quotes=off
Feature: Lint a feature file

  Scenario: Warn about comments
    Given a feature file containing:
      """
      Feature: Eating cucumbers

        # Explain the setup
        Scenario: Eat 5 out of 12
          Given there are 12 cucumbers
          When I eat 5 cucumbers
          Then I have 7 cucumbers
      """
    And the lint rule "comment" is set to "warning"
    When I lint it with Cuke
    Then lint reports:
      | line | severity | rule    |
      | 3    | warning  | comment |

  Scenario: Report an unterminated quotation
    Given a feature file containing:
      """
      Feature: Eating cucumbers

        Scenario: Eat 5 out of 12
          Given there are "12 cucumbers
          When I eat 5 cucumbers
          Then I have 7 cucumbers
      """
    And the lint rule "unterminated-quote" is set to "error"
    When I lint it with Cuke
    Then lint reports:
      | line | severity | rule               |
      | 4    | error    | unterminated-quote |

  Scenario: Report an empty scenario
    Given a feature file containing:
      """
      Feature: Eating cucumbers
        Scenario: Eating
      """
    And the lint rule "empty-scenario" is set to "error"
    When I lint it with Cuke
    Then lint reports:
      | line | severity | rule           |
      | 2    | error    | empty-scenario |

  Scenario: Warn about a keyword in prose
    Given a feature file containing:
      """
      Feature: Eating cucumbers

        Feature: A game for two players
        Scenario: Eat 5 out of 12
          Given there are 12 cucumbers
          When I eat 5 cucumbers
          Then I have 7 cucumbers
      """
    And the lint rule "keyword-in-prose" is set to "warning"
    When I lint it with Cuke
    Then lint reports:
      | line | severity | rule             |
      | 3    | warning  | keyword-in-prose |

  Scenario: Report steps out of order
    Given a feature file containing:
      """
      Feature: Eating cucumbers

        Scenario: Eat 5 out of 12
          When there are 12 cucumbers
          Given I eat 5 cucumbers
          Then I have 7 cucumbers
      """
    And the lint rule "step-flow" is set to "error"
    When I lint it with Cuke
    Then lint reports:
      | line | severity | rule      |
      | 5    | error    | step-flow |

  Scenario: Report an initial conjunction
    Given a feature file containing:
      """
      Feature: Eating cucumbers

        Scenario: Eat 5 out of 12
          And there are 12 cucumbers
          When I eat 5 cucumbers
          Then I have 7 cucumbers
      """
    And the lint rule "initial-conjunction" is set to "error"
    When I lint it with Cuke
    Then lint reports:
      | line | severity | rule                |
      | 4    | error    | initial-conjunction |

  Scenario: Report a missing When
    Given a feature file containing:
      """
      Feature: Eating cucumbers

        Scenario: Eat 5 out of 12
          Given there are 12 cucumbers
          And I eat 5 cucumbers
          Then I have 7 cucumbers
      """
    And the lint rule "missing-when" is set to "error"
    When I lint it with Cuke
    Then lint reports:
      | line | severity | rule         |
      | 4    | error    | missing-when |

  Scenario: Report a missing Then
    Given a feature file containing:
      """
      Feature: Eating cucumbers

        Scenario: Eat 5 out of 12
          Given there are 12 cucumbers
          When I eat 5 cucumbers
          And I have 7 cucumbers
      """
    And the lint rule "missing-then" is set to "error"
    When I lint it with Cuke
    Then lint reports:
      | line | severity | rule         |
      | 4    | error    | missing-then |

  Scenario: Report consecutive When steps
    Given a feature file containing:
      """
      Feature: Eating cucumbers

        Scenario: Eat 5 out of 12
          Given there are 12 cucumbers
          When I eat 5 cucumbers
          And I have 7 cucumbers
      """
    And the lint rule "single-when" is set to "error"
    When I lint it with Cuke
    Then lint reports:
      | line | severity | rule        |
      | 6    | error    | single-when |

  Scenario: Require a conjunction between steps of the same kind
    Given a feature file containing:
      """
      Feature: Eating cucumbers

        Scenario: Eat 5 out of 12
          Given there are 12 cucumbers
          Given I eat 5 cucumbers
          Then I have 7 cucumbers
      """
    And the lint rule "use-conjunction" is set to "error"
    When I lint it with Cuke
    Then lint reports:
      | line | severity | rule            |
      | 5    | error    | use-conjunction |

  Scenario: Require Given steps in a Background
    Given a feature file containing:
      """
      Feature: Eating cucumbers
        Background:
          When there are cucumbers
        Scenario: Eating
          When I eat cucumbers
          Then I am full
      """
    And the lint rule "background-given" is set to "error"
    When I lint it with Cuke
    Then lint reports:
      | line | severity | rule             |
      | 3    | error    | background-given |

  Scenario: Find setup shared by scenarios
    Given a feature file containing:
      """
      Feature: Eating cucumbers
        Scenario: Eating one
          Given there are cucumbers
          When I eat one cucumber
          Then I am full
        Scenario: Eating two
          Given there are cucumbers
          When I eat two cucumbers
          Then I am full
      """
    And the lint rule "use-background" is set to "warning"
    When I lint it with Cuke
    Then lint reports:
      | line | severity | rule           |
      | 3    | warning  | use-background |
      | 7    | warning  | use-background |

  Scenario: Require an Examples name
    Given a feature file containing:
      """
      Feature: Eating cucumbers

        Scenario Outline: Eating
          Given there are <start> cucumbers
          When I eat <eat> cucumbers
          Then I have <left> cucumbers

          Examples:
            | start | eat | left |
            | 12    | 5   | 7    |
            | 20    | 5   | 15   |
      """
    And the lint rule "examples-name" is set to "error"
    When I lint it with Cuke
    Then lint reports:
      | line | severity | rule          |
      | 8    | error    | examples-name |

  Scenario: Require a body row in an Examples table
    Given a feature file containing:
      """
      Feature: Eating cucumbers
        Scenario Outline: Eating
          Given there are <start> cucumbers
          Examples: Amounts
            | start |
      """
    And the lint rule "examples-table" is set to "error"
    When I lint it with Cuke
    Then lint reports:
      | line | severity | rule           |
      | 4    | error    | examples-table |

  Scenario: Require Examples for an outline
    Given a feature file containing:
      """
      Feature: Eating cucumbers
        Scenario Outline: Eating
          Given there are <start> cucumbers
      """
    And the lint rule "outline-examples" is set to "error"
    When I lint it with Cuke
    Then lint reports:
      | line | severity | rule             |
      | 2    | error    | outline-examples |

  Scenario: Require a minimum number of Examples rows
    Given a feature file containing:
      """
      Feature: Eating cucumbers

        Scenario Outline: Eating
          Given there are <start> cucumbers
          When I eat <eat> cucumbers
          Then I have <left> cucumbers

          Examples: Amounts
            | start | eat | left |
            | 12    | 5   | 7    |

      """
    And the lint rule "minimum-examples" is set to "error"
    When I lint it with Cuke
    Then lint reports:
      | line | severity | rule             |
      | 3    | error    | minimum-examples |

  Scenario: Report an unused Examples column
    Given a feature file containing:
      """
      Feature: Eating cucumbers

        Scenario Outline: Eating
          Given there are <start> cucumbers
          When I eat <eat> cucumbers
          Then I have <left> cucumbers

          Examples: Amounts
            | start | eat | spare |
            | 12    | 5   | 7    |
            | 20    | 5   | 15   |
      """
    And the lint rule "unused-example-variable" is set to "error"
    When I lint it with Cuke
    Then lint reports:
      | line | severity | rule                    |
      | 9    | error    | unused-example-variable |

  Scenario: Require a Feature name
    Given a feature file containing:
      """
      Feature:
        Scenario: Eating
          Given there are 12 cucumbers
      """
    And the lint rule "feature-name" is set to "error"
    When I lint it with Cuke
    Then lint reports:
      | line | severity | rule         |
      | 1    | error    | feature-name |

  Scenario: Require a Scenario name
    Given a feature file containing:
      """
      Feature: Eating cucumbers
        Scenario:
          Given there are 12 cucumbers
      """
    And the lint rule "scenario-name" is set to "error"
    When I lint it with Cuke
    Then lint reports:
      | line | severity | rule          |
      | 2    | error    | scenario-name |

  Scenario: Accept a Feature description
    Given a feature file containing:
      """
      Feature: Eating cucumbers

        As a hungry person
        I want to eat cucumbers
        So that I am no longer hungry

        Scenario: Eating
          Given there are 12 cucumbers
      """
    And the lint rule "feature-description" is set to "error"
    When I lint it with Cuke
    Then lint reports no diagnostics

  Scenario: Require a Feature description
    Given a feature file containing:
      """
      Feature: Eating cucumbers
        Scenario: Eating
          Given there are 12 cucumbers
      """
    And the lint rule "feature-description" is set to "error"
    When I lint it with Cuke
    Then lint reports:
      | line | severity | rule                |
      | 1    | error    | feature-description |

  Scenario: Report duplicate Scenario names
    Given a feature file containing:
      """
      Feature: Eating cucumbers
        Scenario: Eating
          Given there are 12 cucumbers
        Scenario: Eating
          Given there are 20 cucumbers
      """
    And the lint rule "duplicate-scenario-name" is set to "error"
    When I lint it with Cuke
    Then lint reports:
      | line | severity | rule                    |
      | 4    | error    | duplicate-scenario-name |

  Scenario: Require capitalized names
    Given a feature file containing:
      """
      Feature: eating cucumbers
        Scenario: Eating
          Given there are 12 cucumbers
      """
    And the lint rule "name-capitalization" is set to "error"
    When I lint it with Cuke
    Then lint reports:
      | line | severity | rule                |
      | 1    | error    | name-capitalization |

  Scenario: Match the Feature name to the filename
    Given a feature file named "example.feature" containing:
      """
      Feature: Eating cucumbers
        Scenario: Eating
          Given there are 12 cucumbers
      """
    And the lint rule "feature-filename" is set to "error"
    When I lint it with Cuke
    Then lint reports:
      | line | severity | rule             |
      | 1    | error    | feature-filename |

  Scenario: Reject an invalid spelling tag
    Given a feature file containing:
      """
      @spell.quotse=de
      Feature: Eating cucumbers
        Scenario: Eating
          Given there are 12 cucumbers
      """
    And the lint rule "spelling-option" is set to "warning"
    When I lint it with Cuke
    Then lint reports:
      | line | severity | rule            |
      | 1    | warning  | spelling-option |

  Scenario: Find duplicate tags
    Given a feature file containing:
      """
      @tasty @tasty
      Feature: Eating cucumbers
        Scenario: Eating
          Given there are 12 cucumbers
      """
    And the lint rule "duplicate-tag" is set to "error"
    When I lint it with Cuke
    Then lint reports:
      | line | severity | rule          |
      | 1    | error    | duplicate-tag |

  Scenario: Find inherited tags repeated on a Scenario
    Given a feature file containing:
      """
      @tasty
      Feature: Eating cucumbers
        @tasty
        Scenario: Eating
          Given there are 12 cucumbers
      """
    And the lint rule "superfluous-tag" is set to "error"
    When I lint it with Cuke
    Then lint reports:
      | line | severity | rule            |
      | 3    | error    | superfluous-tag |

  Scenario: Find tags shared by all Scenarios
    Given a feature file containing:
      """
      Feature: Eating cucumbers
        @tasty
        Scenario: Eating
          Given there are 12 cucumbers
        @tasty
        Scenario: Sharing
          Given there are 20 cucumbers
      """
    And the lint rule "homogeneous-tag" is set to "warning"
    When I lint it with Cuke
    Then lint reports:
      | line | severity | rule            |
      | 2    | warning  | homogeneous-tag |

  Scenario: Restrict a tag
    Given a feature file containing:
      """
      @blocked
      Feature: Eating cucumbers
        Scenario: Eating
          Given there are 12 cucumbers
      """
    And the lint rule "restricted-tag" is set to "error"
    And the lint setting "restrictedTags" contains "@blocked"
    When I lint it with Cuke
    Then lint reports:
      | line | severity | rule           |
      | 1    | error    | restricted-tag |

  Scenario: Find an obsolete tag
    Given a feature file containing:
      """
      @old
      Feature: Eating cucumbers
        Scenario: Eating
          Given there are 12 cucumbers
      """
    And the lint rule "obsolete-tag" is set to "warning"
    And the lint setting "obsoleteTags" contains "@old"
    When I lint it with Cuke
    Then lint reports:
      | line | severity | rule         |
      | 1    | warning  | obsolete-tag |

  Scenario: Disallow a quotation style
    Given a feature file containing:
      """
      Feature: Eating cucumbers
        Scenario: Eating
          Given “fresh” cucumbers
      """
    And the lint rule "quotation-style" is set to "error"
    And curly double quotation marks are disallowed
    When I lint it with Cuke
    Then lint reports:
      | line | severity | rule            |
      | 3    | error    | quotation-style |

  Scenario: Disallow a period at the end of a step
    Given a feature file containing:
      """
      Feature: Eating cucumbers
        Scenario: Eating
          Given there are 12 cucumbers.
      """
    And the lint rule "step-period" is set to "error"
    When I lint it with Cuke
    Then lint reports:
      | line | severity | rule        |
      | 3    | error    | step-period |

  Scenario: Restrict a word in Then steps
    Given a feature file containing:
      """
      Feature: Eating cucumbers
        Scenario: Eating
          Given there are 12 cucumbers
          Then there should be 10 cucumbers
          And there should be some left
      """
    And the lint rule "restricted-pattern" is set to "warning"
    And the word "should" is restricted in Then steps
    When I lint it with Cuke
    Then lint reports:
      | line | severity | rule               |
      | 4    | warning  | restricted-pattern |
      | 5    | warning  | restricted-pattern |

  Scenario: Report a feature without scenarios
    Given a feature file containing:
      """
      Feature: Eating cucumbers
      """
    And the lint rule "empty-feature" is set to "error"
    When I lint it with Cuke
    Then lint reports:
      | line | severity | rule          |
      | 1    | error    | empty-feature |

  Scenario: Report an empty Background
    Given a feature file containing:
      """
      Feature: Eating cucumbers
        Background:
        Scenario: Eating
          Given there are cucumbers
      """
    And the lint rule "empty-background" is set to "error"
    When I lint it with Cuke
    Then lint reports:
      | line | severity | rule             |
      | 2    | error    | empty-background |

  Scenario: Report a Background used by one scenario
    Given a feature file containing:
      """
      Feature: Eating cucumbers
        Background:
          Given there are cucumbers
        Scenario: Eating
          When I eat a cucumber
      """
    And the lint rule "background-only-scenario" is set to "error"
    When I lint it with Cuke
    Then lint reports:
      | line | severity | rule                     |
      | 2    | error    | background-only-scenario |

  Scenario: Report too many scenario steps
    Given a feature file containing:
      """
      Feature: Eating cucumbers
        Scenario: Eating
          Given cucumber 1
          And cucumber 2
          And cucumber 3
          And cucumber 4
          And cucumber 5
          And cucumber 6
          And cucumber 7
          And cucumber 8
          And cucumber 9
          And cucumber 10
          And cucumber 11
          And cucumber 12
          And cucumber 13
          And cucumber 14
          And cucumber 15
          And cucumber 16
      """
    And the lint rule "scenario-size" is set to "error"
    When I lint it with Cuke
    Then lint reports:
      | line | severity | rule          |
      | 2    | error    | scenario-size |

  Scenario: Require a tag value in parentheses
    Given a feature file containing:
      """
      @skip=BUG-42
      Feature: Eating cucumbers
        Scenario: Eating
          Given there are 12 cucumbers
      """
    And the lint rule "tag-form" is set to "error"
    And the tag convention:
      """
      tag: '@skip'
      parentheses: required
      """
    When I lint it with Cuke
    Then lint reports:
      | line | severity | rule     |
      | 1    | error    | tag-form |

  Scenario: Require a companion tag
    Given a feature file containing:
      """
      @skip(BUG-42)
      Feature: Eating cucumbers
        Scenario: Eating
          Given there are 12 cucumbers
      """
    And the lint rule "tag-dependency" is set to "warning"
    And the tag convention:
      """
      tag: '@skip'
      requires: '^@tracked$'
      """
    When I lint it with Cuke
    Then lint reports:
      | line | severity | rule           |
      | 1    | warning  | tag-dependency |
