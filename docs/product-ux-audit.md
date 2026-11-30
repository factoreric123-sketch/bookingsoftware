# Avello product UX audit

The most consequential usability issues were unclear action states, essential controls hidden by scrolling, and screens that presented unavailable features as working controls.

| Area | Finding and change |
| --- | --- |
| Landing and navigation | Checked the responsive navigation and section links. The mobile menu exposes sign-in and closes after a section is selected. |
| Sign-in, password reset, and invitations | Made authentication errors announce to assistive technology. Reset inputs work with password managers, and the invitation uses a centered layout with a distinct account-switch action. |
| Workspace onboarding | Added a mobile step indicator, named opening-hours controls, and blocked invalid time ranges and booking URLs with an explanation. Replaced the disabled calendar options and decorative booking button with informational content. |
| Overview and workspace search | Reviewed the navigation entry points. The regression walk-through checks that search can open a matching customer and browser Back returns to the previous section. |
| Calendar and availability | Exercised month-to-day navigation and the block-time dialog. The shared dialog prevents accidental dismissal by outside clicks and keeps background scrolling from fighting the dialog. |
| Bookings and approvals | Put Create booking and Cancel in a persistent footer. Added a confirmation dialog for declining a request and explained that it releases the slot. Availability failures produce an error state. |
| Customer booking and management | Exercised service and time selection, required intake, confirmation, and the private management link with fixture data. |
| Booking-page setup and sharing | Checked draft preview, service selection, discard, and the public-page card. The live site was serving earlier assets when checked, even though GitHub had the updated card. |
| Customers | Exercised creation, profile editing, import-dialog access, search, and filtered CSV export. |
| Services | Added specific guidance for invalid duration, price, buffers, and group capacity. Kept Save and Cancel visible, with failed saves reported within the dialog. |
| Team and staff schedule | Checked access to the team-profile dialog and invitation screen. Adjusted staff schedule headings and narrow-screen row layout. |
| Form builder and submissions | Kept validation and save controls visible while editing long forms. View submissions now moves focus to the results. Search and form selection have distinct accessible names. |
| Public forms | Improved input sizing and error announcements. Submission locks inputs and moves focus to the receipt. Opening a different form starts a fresh response. |
| Invoices and manual payments | Kept payment controls in reach on smaller screens and separated the status label from the Record payment action. Clarified the distinction between online and manual payments. |
| Analytics and business settings | Regression walk-through exercises date ranges, export, validation, and discarding booking-rule changes. |
| Messages and integrations | Replaced an unusable composer and redundant disabled buttons with setup statuses. |
| Phone and AI | Sandbox calls save to the test log without creating customer profiles. The dialog explains unavailable times and surfaces save failures. |
| Automations | Checked the workflow creation dialog. Execution requires a production job runner. |

Browser verification uses Chrome viewport emulation and fixture data. Provider delivery, live financial transactions, production account changes, native mobile browsers, and exhaustive testing of every role and configuration require separate verification.
