/** Places that are never read, or are left out of a whole drive. Checked for all three systems on any of them. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { looksSecret, systemPlace } from '../src/core/protected.ts';
import type { Machine } from '../src/core/protected.ts';

test('names of password and key stores are caught, and ordinary papers are not', () => {
  for (const n of ['Passwords.docx', 'my passwords (2).txt', 'PASSWORD.md', 'Chrome Passwords.csv', 'passwords_export.csv', 'api-keys.txt', 'recovery codes.txt', 'Contraseñas.txt', 'Emergency Kit.pdf', 'id_rsa.txt', 'secrets.json', 'service-account.json', 'logins old.csv'])
    assert.ok(looksSecret(n), n);
  for (const n of ['Trade secrets agreement.docx', 'Keynote speech.md', 'Password policy.docx', 'Passport.pdf', 'Key terms.docx', 'login.ts', 'passwords.py', 'Monkeys.txt', 'Secretary notes.txt'])
    assert.ok(!looksSecret(n), n);
  for (const n of ['Keychains', '1Password', 'Passwords', 'secrets']) assert.ok(looksSecret(n, true), n);
  for (const n of ['Login page', 'Keys and locks Ltd', 'Secret', 'Contracts']) assert.ok(!looksSecret(n, true), n);
});

test('a whole drive leaves out system folders, app data and other accounts, and keeps your own', () => {
  const mac: Machine = { platform: 'darwin', homes: ['/Users/sam'] }, win: Machine = { platform: 'win32', homes: ['C:\\Users\\sam'] }, linux: Machine = { platform: 'linux', homes: ['/home/sam'] };
  const check = (m: Machine, out: string[], kept: string[]) => {
    for (const p of out) assert.ok(systemPlace(p, m), p);
    for (const p of kept) assert.ok(!systemPlace(p, m), p);
  };
  check(mac, ['/System', '/library', '/private', '/Users/alex', '/Users/sam/Library', '/Volumes/Old disk/System', '/Users/sam/Pictures/Photos.photoslibrary', '/Users/sam/Code/venv'],
    ['/Users', '/Users/sam', '/Users/Shared', '/Users/sam/Documents', '/Users/sam/Documents/Library', '/Volumes/Backup', '/Users/sam/Documents/System']);
  check(win, ['C:\\Windows', 'c:\\program files (x86)', 'D:\\$RECYCLE.BIN', 'C:\\Users\\alex', 'C:\\Users\\Default', 'C:\\Users\\sam\\AppData', 'D:\\Users\\alex'],
    ['C:\\Users', 'C:\\Users\\sam', 'c:\\users\\SAM', 'C:\\Users\\Public', 'C:\\Users\\sam\\OneDrive', 'D:\\Clients', 'D:\\Clients\\Windows']);
  check(linux, ['/proc', '/etc', '/home/alex'], ['/home', '/home/sam', '/home/sam/etc', '/mnt', '/media']);
  // An account whose home sits in a folder that is otherwise left out.
  check({ platform: 'linux', homes: ['/var/lib/sam'] }, ['/var/log'], ['/var', '/var/lib', '/var/lib/sam']);
});
