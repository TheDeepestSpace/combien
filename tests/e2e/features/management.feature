Feature: Accounts, Categories, and Strict Day-Match Currencies
  As a user managing multiple accounts and currencies
  I want strict daily manual FX rates with clear missing-rate alerts

  Scenario: Adding an account with legacy Profile ID and resolving a strict missing FX rate
    Given the database is seeded with realistic multi-month financial data
    When I open the application
    And I navigate to "accounts"
    And I create an account named "Euro Cash" with currency "EUR" and profile "eu-legacy"
    Then the accounts table should contain "Euro Cash"
    And the accounts table should contain "eu-legacy"
    When I navigate to "transactions"
    And I enter an expense on account "Euro Cash" for date "2026-12-19" amount "65.00" category "Groceries" receiver "Boulangerie"
    Then the transactions table should show a "Missing FX" warning
    And the Currencies nav badge should show "1"
    When I navigate to "currencies"
    Then I should see the missing exchange rates alert for "2026-12-19" and "EUR"
    When I save a manual exchange rate for "2026-12-19" currency "EUR" price "0.65"
    Then the missing exchange rates alert should disappear
    When I navigate to "transactions"
    Then the transactions table should contain "-$100.00"
    And no external network requests were made
