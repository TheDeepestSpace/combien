Feature: Financial Dashboard and Local-First Privacy
  As a personal finance user
  I want an interactive dashboard mirroring my Excel analytics
  With zero external network requests

  Scenario: Dashboard renders all KPIs, weekly transactions, charts, and makes zero external calls
    Given the database is seeded with realistic multi-month financial data
    When I open the application
    Then I should see the Dashboard page
    And the Net Worth KPI should display "$26,388.85"
    And the This Month Spending KPI should display "$2,425.00"
    And the weekly transactions table should contain "Costco"
    And the Groceries monthly limit tracker should show "$540.00" spent
    And I should see 6 rendered dashboard charts
    And no external network requests were made

  Scenario: Updating dashboard cutoff and month window persists settings
    Given the database is seeded with realistic multi-month financial data
    When I open the application
    And I set the monthly chart minimum cutoff to "200"
    And I set the monthly chart months to "4"
    Then the monthly chart cutoff input should equal "200"
    And the monthly chart months input should equal "4"
    And no external network requests were made
