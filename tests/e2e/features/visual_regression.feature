Feature: Visual Regression Snapshots
  As a maintainer
  I want UI screenshots tracked in git and compared against baselines
  So that unintended visual regressions are caught automatically

  Scenario: Key application screens match git-tracked baseline screenshots
    Given the database is seeded with realistic multi-month financial data
    When I open the application
    Then the screen should match baseline screenshot "dashboard-light"
    When I navigate to "transactions"
    Then the screen should match baseline screenshot "transactions"
    When I navigate to "accounts"
    Then the screen should match baseline screenshot "accounts"
    When I navigate to "categories"
    Then the screen should match baseline screenshot "categories"
    When I navigate to "currencies"
    Then the screen should match baseline screenshot "currencies"
    When I navigate to "io"
    Then the screen should match baseline screenshot "import-export"
    When I navigate to "dashboard"
    And I toggle dark mode
    Then the screen should match baseline screenshot "dashboard-dark"
    And no external network requests were made
