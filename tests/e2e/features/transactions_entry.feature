Feature: Keyboard-First Transaction Entry and Transfers
  As an Excel power user
  I want Tab and Enter data entry with Expense/Income toggle, absolute amounts, and sticky Date + Account
  So that manual bookkeeping is as fast as a spreadsheet

  Scenario: Rapid Tab + Enter entry with Expense/Income toggle, HH:MM:SS timestamp, and sticky Date & Account
    Given the database is seeded with realistic multi-month financial data
    When I open the application
    And I navigate to "transactions"
    And I enter an expense via keyboard for date "2026-12-19" time "15:22:33" amount "42.50" category "Restaurants" receiver "Local Diner" note "Lunch"
    Then the transactions table should contain "Local Diner"
    And the transactions table should contain "2026-12-19 15:22:33"
    And the transactions table should contain "-$42.50"
    And the quick entry date should remain sticky at "2026-12-19"
    When I enter an income via keyboard with amount "350.00" receiver "Side Gig" note "Consulting"
    Then the transactions table should contain "Side Gig"
    And the transactions table should contain "+$350.00"
    And no external network requests were made

  Scenario: Record an inter-account transfer excluded from reports
    Given the database is seeded with realistic multi-month financial data
    When I open the application
    And I navigate to "transactions"
    And I record a transfer of "250" from "Checking" to "Savings"
    Then the transactions table should contain "Transferred to Savings"
    And the transactions table should contain "Received from Checking"
    And no external network requests were made
