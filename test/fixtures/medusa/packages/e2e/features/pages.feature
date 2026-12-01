Feature: Pages
  # Given a comment that is not a step
  Scenario: Open the list
    Given a signed-in admin
    And the shop has 3 items
    When the user opens the list page
    Then the page shows "Hello"
    And the page is empty
    But a step nobody defined

  Scenario Outline: Outline
    Given a signed-in <role>
    Then the page shows "<text>"

    Examples:
      | role  | text |
      | admin | x    |

  Scenario: Doc string
    When the user clicks apply
      """
      Given this is not a step
      """
    Then the page is empty
