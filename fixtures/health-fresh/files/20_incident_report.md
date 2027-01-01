# Incident INC-20931: Payroll portal unavailable

**Severity:** P2  
**Opened:** 2026-09-28 07:14 AEST  
**Resolved:** 2026-09-28 10:52 AEST  
**Incident lead:** Harriet Yuen  
**Scribe:** Dom Petrakis

## Summary
Staff at Corellia Freight could not log in to the payroll portal for just over three and a half hours on timesheet approval day. Root cause was an expired TLS certificate on the single sign-on proxy (`sso-prx-02`, 10.20.4.17).

## Timeline
- 07:14 Helpdesk ticket from the Dandenong depot: "payroll says not secure"
- 07:31 Harriet confirms on two browsers, pages on-call
- 07:55 Dom finds cert expired at 00:00 UTC
- 08:20 New cert requested, CA validation email goes to a mailbox nobody monitors (`certs-old@corellia.example.com`)
- 09:40 Validation completed via DNS instead
- 10:05 Cert installed on proxy 02; proxy 01 found to have the same expiry, would have failed on failover
- 10:52 Both proxies healthy, confirmed by depot

## Impact
412 users. 63 timesheets approved late; Finance ran a supplementary pay run costing $1,850 in bank fees and overtime.

## What went well
The old runbook had the right restart order.

## What didn't
- Expiry monitoring only covered public web servers
- Ownership of the SSO proxies was unclear after the reorg
- Symptoms were first misdiagnosed as a network fault

## Actions
| Action | Owner | Due |
|---|---|---|
| Add all internal certs to monitoring | Dom | 9 Oct |
| Move validation to DNS | Harriet | 16 Oct |
| Retire certs-old mailbox | Priscilla | 30 Oct |
| Quarterly failover test | Harriet | Q1 |

Vendor case with Keystone Identity: KI-558812. Out-of-hours contact: +61 491 570 006.
