Feature: Admin grid

  Scenario: Rows
    Given the admin is logged in
    And the grid "products" lists 12 rows
    Then I should see "Saved" flash message
    And the title is "Products"
    And a user types "quoted"
    And buyer is on the "Cart" page
    And the page is empty
