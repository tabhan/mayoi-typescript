@cart
Feature: Cart
  Steps of an Oro bundle's e2e tests.

  Background:
    Given the admin is logged in

  Scenario: Add to the cart
    Given a signed-in buyer
    And the cart has 3 items
    When the user opens the list page
    Then the page shows "Hello"
    And the page is empty
    But a step nobody defined
    * the order "SO-1" is placed
    # Then the page is empty
    And the user clicks apply

  Scenario Outline: Roles
    Given a signed-in <role>
    Then the page shows "<text>"
    And the cart has <n> items

    Examples:
      | role  | text | n |
      | buyer | Hi   | 2 |

  Scenario: Doc string
    When the user opens the detail page
    Then the page shows this json
      """
      Given this is not a step
      """
    And the page is empty
