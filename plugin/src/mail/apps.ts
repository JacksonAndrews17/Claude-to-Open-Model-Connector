/**
 * The app registrations Halfdoor signs in with, and every address it contacts for mail.
 * A client id is public in an app people install. Neither company treats it as a secret.
 */
import type { MailApp, MailProvider } from '../contract/index.ts';

/** Halfdoor's own registrations. With a company that isn't listed, a person needs their own, under `mail_apps` in the settings. */
export const APPS: Partial<Record<MailProvider, MailApp>> = {
  microsoft: { client_id: 'b55524b6-87aa-49d2-b610-51df569610f8' },
};

export interface Hosts {
  google: { authorize: string; token: string; revoke: string; api: string };
  microsoft: { authorize: string; token: string; api: string };
}
/** Fixed in code, so a settings file cannot send mail or a sign-in anywhere else. */
export const HOSTS: Hosts = {
  google: {
    authorize: 'https://accounts.google.com/o/oauth2/v2/auth', token: 'https://oauth2.googleapis.com/token',
    revoke: 'https://oauth2.googleapis.com/revoke', api: 'https://gmail.googleapis.com/gmail/v1/users/me',
  },
  microsoft: {
    authorize: 'https://login.microsoftonline.com/common/oauth2/v2.0/authorize', token: 'https://login.microsoftonline.com/common/oauth2/v2.0/token',
    api: 'https://graph.microsoft.com/v1.0/me',
  },
};

/** The smallest permission that does the job. None of them can change, send or delete anything. */
export const PERMISSION = {
  google: { full: 'https://www.googleapis.com/auth/gmail.readonly', details: 'https://www.googleapis.com/auth/gmail.metadata' },
  microsoft: { full: 'https://graph.microsoft.com/Mail.Read', details: 'https://graph.microsoft.com/Mail.ReadBasic' },
} as const;
