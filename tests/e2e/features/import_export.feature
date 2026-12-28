Feature: Historical Workbook Import, Bank CSV Import, and Local Exports
  As a user migrating years of Excel data
  I want to preview and import my workbook and export SQLite or CSV locally

  Scenario: Preview and commit an Excel workbook with HH:MM:SS timestamps and orphan accounts
    When I open the application
    And I navigate to "io"
    And I upload a sample financial workbook for preview
    Then the workbook preview should show "3" transactions and "2" accounts
    When I commit the workbook import
    Then the workbook import result should confirm "3" imported transactions
    When I navigate to "transactions"
    Then the transactions table should contain "Trader Joes"
    And the transactions table should contain "2026-12-15 16:42:19"
    And the transactions table should contain "-$100.00"
    When I navigate to "accounts"
    Then the accounts table should contain "Account #9 (Imported)"
    And no external network requests were made

  Scenario: Import a bank CSV file and download local backups
    Given the database is seeded with realistic multi-month financial data
    When I open the application
    And I navigate to "io"
    And I upload and import a sample bank CSV
    Then the CSV import result should confirm "2" imported rows
    And the SQLite and CSV export endpoints should return valid files
    And no external network requests were made

  Scenario: Stage a bank statement, review it in the modal, resume, commit, and dedupe
    Given the database is seeded with realistic multi-month financial data
    When I open the application
    And I navigate to "io"
    And I process the sample bank statement
    Then the import review modal should list "4" rows
    And the screen should match baseline screenshot "bank-import-modal"
    When I set the category of import row "CORNER BAKERY" to "Restaurants"
    And I apply it to similar import rows
    And I set the category of import row "PAYROLL ACME" to "Salary"
    And I set the category of import row "FRESH MARKET" to "Groceries"
    Then the screen should match baseline screenshot "bank-import-modal-edited"
    When I close the import review modal
    Then the pending import banner should show "Pending import (4 uncommitted)"
    When I navigate to "transactions"
    Then the transactions table should not contain "CORNER BAKERY"
    When I reopen the pending import and commit it
    Then the pending import banner should be gone
    And the transactions table should contain "CORNER BAKERY"
    When I navigate to "io"
    And I process the sample bank statement
    Then the import review modal should flag "4" duplicates
    And the screen should match baseline screenshot "bank-import-modal-duplicates"
    When I discard the whole import
    Then the pending import banner should be gone
    And no external network requests were made
