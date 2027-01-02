# Project notes: Booking system migration

Client: Tanzschule Wirbelwind (Frau Ebru Yildiz, owner)
Our side: Lena H., Tobias "Tobi" Renner, and me
Invoice reference: WW-2026-031

## Background

The dance school runs its course bookings on a spreadsheet plus a very old PHP form. They want online sign-up, automatic waiting lists and a clean export for the tax advisor. Budget agreed in November: 6.800 € net, of which 2.000 € was paid on signature.

## Meeting, 4 December (at the studio)

Present: Ebru, her receptionist Jule, Tobi, me.

- Courses run in blocks of ten weeks. Siblings get 15% off the second child.
- Trial lessons are free but must be booked, because Studio 2 holds at most 14.
- Jule currently types every form by hand. She estimates six hours a week.
- Ebru wants the old customer list imported, about 900 rows. Many are duplicates ("M. Schulz", "Schulz, Mia", "mia s").
- The tax advisor is Kanzlei Brandt. They want CSV with semicolons and comma decimals.

Decision: we do not import health notes from the old sheet. Things like "Asthma" or "Knie" were typed into a comments column and there's no consent for keeping them.

## Technical

- Hosting: the client's existing provider. Login is in the password manager, not here.
- Payments: SEPA mandate via the provider's form. We never store the IBAN ourselves. Test mandate uses DE02 1203 0000 0000 2020 51.
- Confirmation mails come from anmeldung@wirbelwind.example.com.
- Staging site at staging.wirbelwind.example.com.

## 11 December

Tobi finished the waiting list logic. Edge case: two people cancel on the same evening and the same person on the waiting list gets two offers. Fixed by locking the offer for 24 hours.

Lena flagged that the old form lets anyone see other families' bookings if you change the number in the address bar. Told Ebru by phone the same day. She took the form offline. We agreed this is not billable.

## 18 December

Call with Ebru (030 23125 417). She is off from 22 December, back 4 January, and in that time Jule decides anything under 200 €.

Open items:

- [ ] Import script: merge duplicates by date of birth + surname
- [ ] Text for the SEPA consent page (waiting for Kanzlei Brandt)
- [ ] Colour of the buttons. Ebru wants "the red from the sign". Nobody knows the code. Tobi to photograph the sign.
- [ ] Train Jule, 2 hours, first week of January

## Notes to self

Don't promise the app. She asks every time. It is not in scope and the answer is "phase two".

Tobi is on parental leave from 1 February, so anything only he understands must be written down by 22 January. Lena takes over the deployment.

Estimate of remaining work: 31 hours. At our internal rate we are about 400 € over, mostly because of the duplicate cleanup. Not raising it with the client.

Mia's mum (the one who complains) emailed again about the Tuesday 16:00 slot. Forwarded to Jule, not ours.
